//! Hardened `git` child-process execution with output caps, timeouts, and stripped env.

use crate::proc::command_hidden;
use serde::Serialize;
use serde_json::{json, Value};
use std::io::Read;
use std::path::Path;
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc};
use std::thread;
use std::time::{Duration, Instant};

// [impl->req~git-50~1]
pub(super) const TIMEOUT: Duration = Duration::from_secs(30);
// [impl->req~git-50~1]
/// Clone, push, and the fetch before a pull or merge.
pub(super) const NETWORK_TIMEOUT: Duration = Duration::from_secs(900);
// [impl->req~git-425~1]
/// `BACKGROUND_FETCH_TIMEOUT_MS` from src/git/fetchPolicy.ts.
pub(super) const BACKGROUND_FETCH_TIMEOUT: Duration = Duration::from_secs(60);
// [impl->req~git-530~1]
/// `GIT_MAX_BUFFER`: git is killed when stdout or stderr passes this size.
const MAX_OUTPUT: usize = 32 * 1024 * 1024;

// [impl->req~git-40~1]
/// Inherited variables that would point git at another repository (`gitEnv`).
const STRIPPED_ENV: [&str; 7] = [
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_INDEX_FILE",
    "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
    "GIT_CONFIG",
    "GIT_CONFIG_GLOBAL",
];

// [impl->req~git-40~1]
/// `NON_INTERACTIVE_ENV` from src/git/fetchPolicy.ts.
pub(super) const NON_INTERACTIVE_ENV: [(&str, &str); 4] = [
    ("GCM_INTERACTIVE", "never"),
    ("SSH_ASKPASS_REQUIRE", "never"),
    ("GIT_ASKPASS", ""),
    ("SSH_ASKPASS", ""),
];

#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct GitRun {
    pub ok: bool,
    pub code: Option<i32>,
    pub stdout: String,
    pub stderr: String,
}

impl GitRun {
    pub(super) fn failed(stderr: impl Into<String>) -> Self {
        GitRun {
            ok: false,
            code: None,
            stdout: String::new(),
            stderr: stderr.into(),
        }
    }

    pub(super) fn done() -> Self {
        GitRun {
            ok: true,
            code: Some(0),
            stdout: String::new(),
            stderr: String::new(),
        }
    }

    pub(super) fn out(&self) -> &str {
        self.stdout.trim()
    }
}

// [impl->req~git-30~1]
/// `GIT_SAFE_CONFIG`: `-c` beats every config file, so a received repository
/// cannot name a command git runs on `status` or `diff`.
fn safe_config() -> Vec<String> {
    let hooks = std::env::temp_dir().join("sailor-no-hooks-does-not-exist");
    [
        "core.fsmonitor=false".to_string(),
        format!("core.hooksPath={}", hooks.display()),
        "core.pager=cat".into(),
        "core.editor=false".into(),
        "core.alternateRefsCommand=".into(),
        "uploadpack.packObjectsHook=".into(),
        "protocol.ext.allow=never".into(),
    ]
    .into_iter()
    .flat_map(|kv| ["-c".to_string(), kv])
    .collect()
}

fn reader<R: Read + Send + 'static>(
    pipe: Option<R>,
    cap: usize,
    over: Arc<AtomicBool>,
) -> mpsc::Receiver<String> {
    let (tx, rx) = mpsc::channel();
    thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(p) = pipe {
            let _ = p.take(cap as u64 + 1).read_to_end(&mut buf);
        }
        if buf.len() > cap {
            over.store(true, Ordering::SeqCst);
            buf = Vec::new();
        }
        let _ = tx.send(String::from_utf8_lossy(&buf).into_owned());
    });
    rx
}

// [impl->req~git-20~1]
// [impl->req~git-40~1]
/// `runGit`: a non-zero exit is data, not an error. `code: None` means git did
/// not start, was killed at `timeout`, or wrote more than `MAX_OUTPUT`.
pub(super) fn run_git(
    args: &[&str],
    cwd: Option<&Path>,
    timeout: Duration,
    extra_env: &[(&str, &str)],
) -> GitRun {
    run_git_capped(args, cwd, timeout, extra_env, MAX_OUTPUT)
}

// [impl->req~git-50~1]
// [impl->req~git-530~1]
pub(super) fn run_git_capped(
    args: &[&str],
    cwd: Option<&Path>,
    timeout: Duration,
    extra_env: &[(&str, &str)],
    cap: usize,
) -> GitRun {
    let mut cmd = command_hidden("git");
    cmd.args(safe_config())
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if let Some(dir) = cwd {
        cmd.current_dir(dir);
    }
    for k in STRIPPED_ENV {
        cmd.env_remove(k);
    }
    cmd.env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_EDITOR", "true")
        .env("GIT_SEQUENCE_EDITOR", "true");
    for (k, v) in extra_env {
        cmd.env(k, v);
    }
    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(e) => return GitRun::failed(e.to_string()),
    };
    let over = Arc::new(AtomicBool::new(false));
    let out = reader(child.stdout.take(), cap, over.clone());
    let errs = reader(child.stderr.take(), cap, over.clone());
    let overflow = || GitRun::failed(format!("git output exceeded {} MB.", MAX_OUTPUT >> 20));
    let start = Instant::now();
    let status = loop {
        match child.try_wait() {
            Ok(Some(s)) => break Some(s),
            Ok(None) if start.elapsed() < timeout && !over.load(Ordering::SeqCst) => {
                thread::sleep(Duration::from_millis(5))
            }
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                break None;
            }
        }
    };
    let Some(status) = status else {
        if over.load(Ordering::SeqCst) {
            return overflow();
        }
        // A grandchild (ssh, a credential helper) may still hold the pipes open.
        let grace = Duration::from_secs(1);
        return GitRun {
            ok: false,
            code: None,
            stdout: out.recv_timeout(grace).unwrap_or_default(),
            stderr: format!("git timed out after {}s.", timeout.as_secs()),
        };
    };
    // A grandchild (ssh, a credential helper) may keep the pipes open after git exits.
    let grace = Duration::from_secs(10);
    let (stdout, stderr) = (
        out.recv_timeout(grace).unwrap_or_default(),
        errs.recv_timeout(grace).unwrap_or_default(),
    );
    if over.load(Ordering::SeqCst) {
        return overflow();
    }
    GitRun {
        ok: status.success(),
        code: status.code(),
        stdout,
        stderr,
    }
}

pub(super) fn git(root: &Path, args: &[&str]) -> GitRun {
    run_git(args, Some(root), TIMEOUT, &[])
}

pub(super) fn git_owned(root: &Path, args: &[String]) -> GitRun {
    git(root, &args.iter().map(String::as_str).collect::<Vec<_>>())
}

/// `gitErrorText` from src/git/output.ts.
pub(super) fn error_text(r: &GitRun) -> String {
    let (e, o) = (r.stderr.trim(), r.stdout.trim());
    if !e.is_empty() {
        return if o.is_empty() {
            e.to_string()
        } else {
            format!("{e}\n{o}")
        };
    }
    if !o.is_empty() {
        return o.to_string();
    }
    match r.code {
        None => "git could not be started.".into(),
        Some(c) => format!("git exited with code {c}."),
    }
}

pub(super) fn non_empty(s: &str) -> Option<String> {
    (!s.is_empty()).then(|| s.to_string())
}

pub(super) fn error(message: impl Into<String>) -> Value {
    json!({ "kind": "error", "message": message.into() })
}

/// Runs `f`, turning an `Err` into a failed run the renderer can show.
pub(super) fn as_run(f: impl FnOnce() -> Result<GitRun, String>) -> GitRun {
    f().unwrap_or_else(GitRun::failed)
}

pub(super) fn status_changes(root: &Path, all_untracked: bool) -> GitRun {
    let mut args = vec!["status", "--porcelain=v1", "-z"];
    if all_untracked {
        args.push("-uall");
    }
    git(root, &args)
}

// [impl->req~git-400~1]
/// `detachedHeadRefusal`: a commit on a detached HEAD belongs to no branch.
pub(super) fn detached_refusal(root: &Path) -> Option<GitRun> {
    let b = git(root, &["symbolic-ref", "--short", "-q", "HEAD"]);
    if b.ok && !b.out().is_empty() {
        return None;
    }
    Some(GitRun::failed(
        "HEAD is not on a branch (detached HEAD), so a commit made now would belong to no branch \
         and would disappear from view the next time you check one out.\n\n\
         Check out a branch first — `git checkout <branch>` — and commit again.",
    ))
}
