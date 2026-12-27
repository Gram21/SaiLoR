//! Process lifecycle, log capture, health probing, and idle shutdown for `llama-server`.

use super::catalog::{digits, require_available, Entry};
use super::install::{installed, runtime};
use super::{model_file, state};
use crate::authz::lock;
use crate::net::LOOPBACK;
use crate::paths::hex;
use crate::proc::command_hidden;
use serde::Serialize;
use std::collections::VecDeque;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Child, Stdio};
use std::sync::{Arc, Mutex, Once};
use std::time::{Duration, Instant};

const IDLE_STOP: Duration = Duration::from_secs(10 * 60);
const HEALTH_TIMEOUT: Duration = Duration::from_secs(120);

// ponytail: one lock serializes all starts (dedupes concurrent starts of one model); per-model locks if two models ever need to start at once.
pub(crate) static START: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
static IDLE: Once = Once::new();

// [impl->req~llm-702~1]
/// `llama-server` arguments for a decision model. Batch sizes equal the context: a request's
/// prompt must fit one micro-batch, else the server answers 500 ("input is too large to
/// process"). One slot: one request at a time. `-lv 4` logs the offload summary that
/// `parse_server_log` reads.
pub(super) fn build_server_args(
    model: &Path,
    port: u16,
    context_tokens: u32,
    gpu: bool,
) -> Vec<String> {
    let c = context_tokens.to_string();
    let mut a: Vec<String> = vec![
        "-m".into(),
        model.to_string_lossy().into_owned(),
        "--host".into(),
        "127.0.0.1".into(),
        "--port".into(),
        port.to_string(),
        "-c".into(),
        c.clone(),
        "-b".into(),
        c.clone(),
        "-ub".into(),
        c,
        "-np".into(),
        "1".into(),
    ];
    let dev: &[&str] = if gpu {
        &["-ngl", "99"]
    } else {
        &["-dev", "none", "-ngl", "0"]
    };
    a.extend(dev.iter().map(|s| s.to_string()));
    a.extend(["--no-webui", "-lv", "4"].map(String::from));
    a
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ServerInfo {
    catalog_id: String,
    base_url: String,
    backend: &'static str,
    using_gpu: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    layers_offloaded: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    note: Option<String>,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ServerStatus {
    catalog_id: String,
    state: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    info: Option<ServerInfo>,
}

// [impl->req~llm-702~1]
/// The real backend, read from the startup log, never from what was asked for:
/// (backend, usingGpu, layersOffloaded).
pub(super) fn parse_server_log(lines: &[String]) -> (&'static str, bool, Option<u32>) {
    let text = lines.join("\n");
    let layers = text.match_indices("offloaded ").find_map(|(i, _)| {
        let rest = &text[i + 10..];
        let (n, rest) = rest.split_once('/')?;
        let (m, rest) = rest.split_once(' ')?;
        (digits(n) && digits(m) && rest.starts_with("layers to GPU")).then(|| n.parse().ok())?
    });
    let lower = text.to_ascii_lowercase();
    let dev = lower.match_indices("using device ").find_map(|(i, _)| {
        let rest = &lower[i + 13..];
        ["mtl", "cuda", "vulkan", "rocm", "hip", "sycl", "opencl"]
            .into_iter()
            .find(|d| rest.starts_with(d))
    });
    let backend = match dev {
        Some("mtl") => "metal",
        Some("cuda") => "cuda",
        Some("vulkan") => "vulkan",
        _ => "cpu",
    };
    // "using device X" is logged even with 0 layers offloaded, so the layer count decides.
    if backend == "cpu" || layers.unwrap_or(0) == 0 {
        return ("cpu", false, layers);
    }
    (backend, true, layers)
}

/// Turn a failed start's log into a sentence the user can act on.
pub(super) fn explain_start_failure(lines: &[String]) -> Option<&'static str> {
    let text = lines.join("\n");
    if text.contains("unknown model architecture") || text.contains("wrong shape") {
        return Some("This llama.cpp build cannot load the model (too old, or an incompatible conversion). Update the runtime.");
    }
    let lower = text.to_ascii_lowercase();
    [
        "out of memory",
        "failed to allocate",
        "erroroutofdevicememory",
    ]
    .iter()
    .any(|p| lower.contains(p))
    .then_some("Not enough memory to load the model.")
}

/// The last `max` complete lines of a stream, plus the unfinished one.
pub(super) struct RingLog {
    lines: VecDeque<String>,
    partial: String,
    max: usize,
}

impl RingLog {
    pub(super) fn new(max: usize) -> Self {
        Self {
            lines: VecDeque::new(),
            partial: String::new(),
            max,
        }
    }

    pub(super) fn push(&mut self, chunk: &str) {
        let text = std::mem::take(&mut self.partial) + chunk;
        let mut parts: Vec<&str> = text.split('\n').collect();
        self.partial = parts.pop().unwrap_or("").to_string();
        for l in parts {
            let l = l.strip_suffix('\r').unwrap_or(l);
            if !l.is_empty() {
                self.lines.push_back(l.to_string());
            }
        }
        while self.lines.len() > self.max {
            self.lines.pop_front();
        }
    }

    pub(super) fn all(&self) -> Vec<String> {
        let mut out: Vec<String> = self.lines.iter().cloned().collect();
        if !self.partial.is_empty() {
            out.push(self.partial.clone());
        }
        out
    }
}

pub(super) struct Running {
    /// Taken (and killed) by `stop`.
    child: Mutex<Option<Child>>,
    api_key: String,
    pub(super) info: ServerInfo,
    last_used: Mutex<Instant>,
}

impl Running {
    fn alive(&self) -> bool {
        lock(&self.child)
            .as_mut()
            .is_some_and(|c| matches!(c.try_wait(), Ok(None)))
    }
}

pub(super) fn spawn_server(bin: &Path, args: &[String], api_key: &str) -> std::io::Result<Child> {
    let mut c = command_hidden(bin);
    // Env, not argv: argv is readable by every local user via the process list.
    c.args(args)
        .env("LLAMA_API_KEY", api_key)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if let Some(d) = bin.parent().filter(|d| !d.as_os_str().is_empty()) {
        c.current_dir(d);
    }
    // Its own process group, so `terminate` reaches everything it starts.
    #[cfg(unix)]
    std::os::unix::process::CommandExt::process_group(&mut c, 0);
    c.spawn()
}

/// Signal the whole process tree: SIGTERM/SIGKILL to the group on unix, `taskkill /T /F` on Windows.
pub(super) fn terminate(child: &Child, hard: bool) {
    #[cfg(unix)]
    {
        let sig = if hard { libc::SIGKILL } else { libc::SIGTERM };
        // SAFETY: kill(2) on the child's own process group (see `spawn_server`).
        unsafe { libc::kill(-(child.id() as libc::pid_t), sig) };
    }
    #[cfg(windows)]
    {
        let _ = hard;
        let _ = command_hidden("taskkill")
            .args(["/pid", &child.id().to_string(), "/T", "/F"])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    }
}

/// Stop gently, then hard after 3 s; reaps the child off-thread.
fn kill(mut child: Child) {
    if !matches!(child.try_wait(), Ok(None)) {
        return;
    }
    std::thread::spawn(move || {
        terminate(&child, false);
        for _ in 0..30 {
            if !matches!(child.try_wait(), Ok(None)) {
                return;
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        terminate(&child, true);
        let _ = child.wait();
    });
}

fn pump(mut src: impl Read + Send + 'static, logs: [Arc<Mutex<RingLog>>; 2]) {
    std::thread::spawn(move || {
        let mut buf = [0; 8192];
        while let Ok(n @ 1..) = src.read(&mut buf) {
            // ponytail: lossy per read, so a UTF-8 char split across reads shows as U+FFFD; buffer the tail if logs ever need exact non-ASCII.
            let text = String::from_utf8_lossy(&buf[..n]);
            for l in &logs {
                lock(l).push(&text);
            }
        }
    });
}

struct LaunchError {
    msg: String,
    no_retry: bool,
}

fn random_key() -> Result<String, String> {
    use ring::rand::SecureRandom;
    let mut key = [0; 24];
    ring::rand::SystemRandom::new()
        .fill(&mut key)
        .map_err(|_| "No secure random source.")?;
    Ok(hex(&key))
}

async fn launch(
    bin: &Path,
    dir: &Path,
    e: &'static Entry,
    gpu: bool,
) -> Result<Running, LaunchError> {
    let plain = |msg: String| LaunchError {
        msg,
        no_retry: false,
    };
    let port = std::net::TcpListener::bind("127.0.0.1:0")
        .and_then(|l| l.local_addr())
        .map_err(|x| plain(x.to_string()))?
        .port();
    let api_key = random_key().map_err(plain)?;
    let args = build_server_args(&model_file(dir, e), port, e.context_tokens, gpu);
    let log = Arc::new(Mutex::new(RingLog::new(200)));
    state().logs.insert(e.id, log.clone());
    // The offload summary sits early in a long startup log; the 200-line ring would drop it.
    let startup = Arc::new(Mutex::new(RingLog::new(2000)));
    let mut child = spawn_server(bin, &args, &api_key).map_err(|x| plain(x.to_string()))?;
    if let Some(s) = child.stdout.take() {
        pump(s, [log.clone(), startup.clone()]);
    }
    if let Some(s) = child.stderr.take() {
        pump(s, [log.clone(), startup.clone()]);
    }
    let base_url = format!("http://127.0.0.1:{port}");
    let deadline = Instant::now() + HEALTH_TIMEOUT;
    let failure = loop {
        if !matches!(child.try_wait(), Ok(None)) {
            break "The local model server exited during startup.";
        }
        if Instant::now() > deadline {
            break "The local model server did not become ready in time.";
        }
        let health = LOOPBACK
            .get(format!("{base_url}/health"))
            .timeout(Duration::from_secs(2))
            .send()
            .await;
        if health.is_ok_and(|r| r.status().is_success()) {
            let (backend, using_gpu, layers_offloaded) = parse_server_log(&lock(&startup).all());
            return Ok(Running {
                child: Mutex::new(Some(child)),
                api_key,
                info: ServerInfo {
                    catalog_id: e.id.into(),
                    base_url,
                    backend,
                    using_gpu,
                    layers_offloaded,
                    note: None,
                },
                last_used: Mutex::new(Instant::now()),
            });
        }
        tokio::time::sleep(Duration::from_millis(150)).await;
    };
    kill(child);
    let mut lines = lock(&startup).all();
    lines.extend(lock(&log).all());
    let hint = explain_start_failure(&lines);
    // An incompatible build/model fails the same way on the CPU, so don't retry there.
    Err(LaunchError {
        msg: hint.unwrap_or(failure).into(),
        no_retry: hint.is_some_and(|h| !h.contains("memory")),
    })
}

/// Ask the freshly started server a tiny question; a build without the route answers 404.
async fn probe_route(r: &Running) -> Result<(), String> {
    let res = LOOPBACK
        .post(format!("{}/v1/systemone", r.info.base_url))
        .header("content-type", "application/json")
        .header("authorization", format!("Bearer {}", r.api_key))
        .body(r#"{"state":"ok","questions":{"q":{"type":"noul","instructions":"Is this text?"}}}"#)
        .timeout(Duration::from_secs(30))
        .send()
        .await
        .map_err(|e| crate::webfetch::cause(&e))?;
    match res.status().as_u16() {
        200..=299 => Ok(()),
        404 | 405 => Err("This llama.cpp build has no System One route (/v1/systemone). Install a newer runtime.".into()),
        501 => Err("This model is not a decision model for this llama.cpp build.".into()),
        s => Err(format!("The local model server rejected the self-test ({s}).")),
    }
}

/// The running server's info, with its idle clock reset; prunes a server that exited.
fn running(id: &str) -> Option<Arc<Running>> {
    let mut s = state();
    let r = s.servers.get(id)?.clone();
    if !r.alive() {
        s.servers.remove(id);
        return None;
    }
    *lock(&r.last_used) = Instant::now();
    Some(r)
}

#[cfg(unix)]
pub(super) fn is_root() -> bool {
    // SAFETY: getuid(2) cannot fail and has no preconditions.
    unsafe { libc::getuid() == 0 }
}

#[cfg(not(unix))]
pub(super) fn is_root() -> bool {
    false
}

/// Clears `state().starting` on drop so panics or cancelled futures never wedge `local_status`.
struct StartingGuard(&'static str);

impl Drop for StartingGuard {
    fn drop(&mut self) {
        state().starting.remove(self.0);
    }
}

async fn start_locked(dir: &Path, e: &'static Entry) -> Result<Arc<Running>, String> {
    if let Some(r) = running(e.id) {
        return Ok(r);
    }
    if is_root() {
        return Err("Refusing to run a model server as root.".into());
    }
    if !installed(dir).iter().any(|m| m.catalog_id == e.id) {
        return Err("The model is not downloaded yet.".into());
    }
    let bin = runtime(dir)
        .await
        .path
        .ok_or("No llama.cpp runtime is installed.")?;
    let bin = PathBuf::from(bin);
    // GPU init can fail on odd drivers or run out of VRAM: try once more on the CPU and say so.
    let mut run = match launch(&bin, dir, e, true).await {
        Ok(r) => r,
        Err(f) if f.no_retry => return Err(f.msg),
        Err(f) => {
            let mut r = launch(&bin, dir, e, false).await.map_err(|f| f.msg)?;
            r.info.note = Some(format!("GPU start failed ({}); running on the CPU.", f.msg));
            r
        }
    };
    run.last_used = Mutex::new(Instant::now());
    let run = Arc::new(run);
    state().servers.insert(e.id, run.clone());
    if let Err(m) = probe_route(&run).await {
        stop(e.id);
        return Err(m);
    }
    *lock(&run.last_used) = Instant::now();
    IDLE.call_once(|| {
        tauri::async_runtime::spawn(async {
            loop {
                tokio::time::sleep(Duration::from_secs(30)).await;
                let idle: Vec<&str> = state()
                    .servers
                    .iter()
                    .filter(|(_, r)| lock(&r.last_used).elapsed() > IDLE_STOP)
                    .map(|(id, _)| *id)
                    .collect();
                idle.into_iter().for_each(stop);
            }
        });
    });
    Ok(run)
}

// [impl->req~llm-702~1]
pub(super) async fn start(dir: &Path, id: &str) -> Result<Arc<Running>, String> {
    let e = require_available(id)?;
    if let Some(r) = running(e.id) {
        return Ok(r);
    }
    let _one = START.lock().await;
    if let Some(r) = running(e.id) {
        return Ok(r);
    }
    state().starting.insert(e.id);
    let _guard = StartingGuard(e.id);
    start_locked(dir, e).await
}

pub(super) fn stop(id: &str) {
    let r = state().servers.remove(id);
    if let Some(child) = r.and_then(|r| lock(&r.child).take()) {
        kill(child);
    }
}

/// On app exit: kill every server's process tree now.
pub(crate) fn stop_all() {
    let servers: Vec<_> = state().servers.drain().map(|(_, r)| r).collect();
    for r in servers {
        if let Some(mut c) = lock(&r.child).take() {
            terminate(&c, true);
            let _ = c.wait();
        }
    }
}

pub(super) fn status() -> Vec<ServerStatus> {
    let ids: Vec<&'static str> = state().servers.keys().copied().collect();
    let mut out: Vec<ServerStatus> = ids
        .into_iter()
        .filter_map(|id| {
            let r = state().servers.get(id)?.clone();
            if !r.alive() {
                state().servers.remove(id);
                return None;
            }
            Some(ServerStatus {
                catalog_id: id.into(),
                state: "running",
                info: Some(r.info.clone()),
            })
        })
        .collect();
    let s = state();
    out.extend(
        s.starting
            .iter()
            .filter(|id| !s.servers.contains_key(*id))
            .map(|id| ServerStatus {
                catalog_id: (*id).into(),
                state: "starting",
                info: None,
            }),
    );
    out
}

/// For `llm_call`: lazily start the model and hand out its origin and per-session API key.
pub(crate) async fn endpoint(dir: &Path, catalog_id: &str) -> Result<(String, String), String> {
    let r = start(dir, catalog_id).await?;
    Ok((r.info.base_url.clone(), r.api_key.clone()))
}
