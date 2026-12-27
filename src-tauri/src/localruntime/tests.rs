// [utest->req~llm-700~1]
// [utest->req~llm-701~1]
// [utest->req~llm-702~1]

use super::catalog::{
    find_entry, id_of, is_release_tag, parse_digest, parse_hf_file, parse_version,
    require_available, select_asset, GhAsset, CATALOG, CLEF, COMMUNITY,
};
use super::commands::local_cancel;
use super::download::{
    allowed_download_url, content_range_starts_at, download_verified, github, huggingface,
    resume_offset, Allow, Download, Host, Progress, CANCELLED,
};
use super::install::{installed, model_install, remove, runtime, InstalledModel};
use super::server::{
    build_server_args, explain_start_failure, is_root, parse_server_log, spawn_server, start,
    status, terminate, RingLog, START,
};
use super::{model_file, models_root, runtime_root, EXE};
use crate::net::mock::{response, serve};
use crate::net::LOOPBACK;
use crate::paths::hex;
use serde_json::json;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

const TAG: &str = "b11349";

fn assets() -> Vec<GhAsset> {
    [
        "macos-arm64.tar.gz",
        "macos-x64.tar.gz",
        "ubuntu-x64.tar.gz",
        "ubuntu-vulkan-x64.tar.gz",
        "ubuntu-arm64.tar.gz",
        "win-cpu-x64.zip",
        "win-cpu-arm64.zip",
        "win-vulkan-x64.zip",
        "win-cuda-12.4-x64.zip",
        "win-cuda-13.4-x64.zip",
    ]
    .map(|n| GhAsset {
        name: format!("llama-{TAG}-bin-{n}"),
        size: 1,
        digest: Some(format!("sha256:{}", "a".repeat(64))),
        browser_download_url: format!("https://github.com/x/{n}"),
    })
    .to_vec()
}

fn pick(platform: &str, arch: &str, backend: &str) -> Option<(String, &'static str)> {
    let a = assets();
    select_asset(&a, TAG, platform, arch, backend).map(|(x, b)| (x.name.clone(), b))
}

#[test]
fn select_asset_per_platform() {
    let name = |p, a, b| pick(p, a, b).unwrap().0;
    assert_eq!(
        name("darwin", "arm64", "metal"),
        format!("llama-{TAG}-bin-macos-arm64.tar.gz")
    );
    assert_eq!(
        name("darwin", "x64", "cpu"),
        format!("llama-{TAG}-bin-macos-x64.tar.gz")
    );
    // Windows prefers Vulkan over CUDA, else CPU.
    assert_eq!(pick("win32", "x64", "cuda").unwrap().1, "vulkan");
    assert!(name("win32", "x64", "vulkan").contains("win-vulkan-x64"));
    assert!(name("win32", "x64", "cpu").contains("win-cpu-x64"));
    assert!(name("win32", "arm64", "vulkan").contains("win-cpu-arm64"));
    assert!(name("linux", "x64", "vulkan").contains("ubuntu-vulkan-x64"));
    assert!(name("linux", "x64", "cpu").contains("ubuntu-x64"));
    assert_eq!(pick("linux", "arm64", "vulkan").unwrap().1, "cpu");
    assert_eq!(pick("freebsd", "x64", "cpu"), None);
    assert_eq!(pick("linux", "ia32", "cpu"), None);
    assert!(select_asset(&[], TAG, "darwin", "arm64", "metal").is_none());
}

#[test]
fn digests_and_tags() {
    assert_eq!(
        parse_digest(Some(&format!("sha256:{}", "AB".repeat(32)))),
        Some("ab".repeat(32))
    );
    for v in [
        "",
        "sha1:abc",
        &format!("sha256:{}", "a".repeat(63)),
        &"a".repeat(64),
    ] {
        assert_eq!(parse_digest(Some(v)), None, "{v}");
    }
    assert_eq!(parse_digest(None), None);
    let tree = json!([
        { "type": "file", "path": "README.md", "size": 5 },
        { "type": "file", "path": "m.gguf", "size": 134, "lfs": { "oid": "c0".repeat(32), "size": 99 } },
    ]);
    assert_eq!(parse_hf_file(&tree, "m.gguf"), Some((99, "c0".repeat(32))));
    assert_eq!(parse_hf_file(&tree, "README.md"), None);
    assert_eq!(parse_hf_file(&tree, "nope"), None);
    assert_eq!(parse_hf_file(&json!({}), "m.gguf"), None);
    assert!(is_release_tag("b11349"));
    for v in ["../b1", "v0.5.0", "b", "b1/2", "b12345678"] {
        assert!(!is_release_tag(v), "{v}");
    }
}

#[test]
fn resume_math() {
    assert_eq!(resume_offset(100, 1000), 100);
    assert_eq!(resume_offset(1000, 1000), 1000);
    assert_eq!(resume_offset(0, 1000), 0);
    assert_eq!(resume_offset(1001, 1000), 0);
    assert!(content_range_starts_at(Some("bytes 100-999/1000"), 100));
    assert!(content_range_starts_at(Some("bytes 100-999/*"), 100));
    assert!(!content_range_starts_at(Some("bytes 0-999/1000"), 100));
    assert!(!content_range_starts_at(None, 100));
}

#[test]
fn download_hosts() {
    for u in [
        "https://github.com/ggml-org/llama.cpp/releases/download/b1/x.zip",
        "https://api.github.com/repos/a/b",
        "https://release-assets.githubusercontent.com/x",
        "https://objects.githubusercontent.com/x",
        "https://github.com:443/x",
    ] {
        assert!(github(u), "{u}");
    }
    for u in [
        "https://huggingface.co/a/b",
        "https://cdn-lfs.huggingface.co/x",
        "https://cas-bridge.xethub.hf.co/x",
    ] {
        assert!(huggingface(u), "{u}");
    }
    for (k, u) in [
        (Host::Github, "http://github.com/x"),
        (Host::Github, "https://evilgithub.com/x"),
        (Host::Github, "https://github.com.evil.io/x"),
        (Host::Github, "https://huggingface.co/x"),
        (Host::HuggingFace, "https://github.com/x"),
        (Host::HuggingFace, "https://nothf.co/x"),
        (Host::Github, "https://user:pw@github.com/x"),
        (Host::Github, "https://github.com:8443/x"),
        (Host::Github, "file:///etc/passwd"),
        (Host::Github, "not a url"),
    ] {
        assert!(!allowed_download_url(k, u), "{u}");
    }
}

#[test]
fn server_flags_and_logs() {
    let m = Path::new("/m/x.gguf");
    let a = build_server_args(m, 5555, 2048, true).join(" ");
    assert_eq!(a, "-m /m/x.gguf --host 127.0.0.1 --port 5555 -c 2048 -b 2048 -ub 2048 -np 1 -ngl 99 --no-webui -lv 4");
    assert!(build_server_args(m, 5555, 2048, false)
        .join(" ")
        .contains("-dev none -ngl 0"));

    let gpu: Vec<String> = [
        "0.00.116.899 I llama_prepare_model_devices: using device MTL0 (Apple M3 Pro) (unknown id) - 13639 MiB free",
        "0.00.228.851 I load_tensors: offloaded 31/31 layers to GPU",
    ]
    .map(String::from)
    .to_vec();
    assert_eq!(parse_server_log(&gpu), ("metal", true, Some(31)));
    let swap = |d: &str| gpu.iter().map(|l| l.replace("MTL0", d)).collect::<Vec<_>>();
    assert_eq!(parse_server_log(&swap("CUDA0")).0, "cuda");
    assert_eq!(parse_server_log(&swap("Vulkan0")).0, "vulkan");
    assert_eq!(parse_server_log(&swap("SYCL0")), ("cpu", false, Some(31)));
    let cpu = [
        "using device MTL0 (Apple M3 Pro)",
        "load_tensors: offloaded 0/31 layers to GPU",
    ]
    .map(String::from);
    assert_eq!(parse_server_log(&cpu), ("cpu", false, Some(0)));
    assert_eq!(parse_server_log(&[]), ("cpu", false, None));

    let explain = |l: &str| explain_start_failure(&[l.to_string()]);
    assert!(
        explain("error loading model: unknown model architecture: 'ggmlc'")
            .unwrap()
            .contains("cannot load")
    );
    assert!(explain("check_tensor_dims: tensor x has wrong shape")
        .unwrap()
        .contains("cannot load"));
    assert!(explain("ggml_vulkan: ErrorOutOfDeviceMemory")
        .unwrap()
        .contains("memory"));
    assert_eq!(explain("something else"), None);

    assert_eq!(
        parse_version("version: 0.5.0-dev (build 11349, commit fb4b2737a)\nbuilt with").as_deref(),
        Some("b11349")
    );
    assert_eq!(
        parse_version("version: 0.5.0-dev (build 0, commit unknown)").as_deref(),
        Some("0.5.0-dev")
    );
    assert_eq!(parse_version("garbage"), None);
}

#[test]
fn ring_log_keeps_the_last_lines() {
    let mut r = RingLog::new(3);
    r.push("a\nb\nc");
    r.push("\r\nd\ne\nf\n");
    assert_eq!(r.all(), ["d", "e", "f"]);
    r.push("par");
    assert_eq!(r.all(), ["d", "e", "f", "par"]);
}

#[test]
fn catalog_matches_the_renderer() {
    let ts = include_str!("../../../src/llm/localCatalog.ts");
    for e in &CATALOG {
        for s in [e.id, e.hf_repo, e.license] {
            assert!(
                ts.contains(&format!("'{s}'")),
                "{s} missing in localCatalog.ts"
            );
        }
        assert!(
            ts.contains(&format!("hfFile: '{}'", e.hf_file)),
            "{}",
            e.hf_file
        );
        assert!(ts.contains(&format!("contextTokens: {}", e.context_tokens)));
        let status = if e.planned.is_some() {
            "planned"
        } else {
            "available"
        };
        assert!(ts.contains(&format!("status: '{status}'")));
    }
    assert!(ts.contains(COMMUNITY) && ts.contains(CLEF));
    assert_eq!(id_of("../x"), Err("Unknown local model.".into()));
    assert_eq!(require_available("clef").err().as_deref(), Some(CLEF));
    assert!(require_available("laya-en-q8").is_ok());
}

fn temp_dir(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("sailor-local-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

fn sha(bytes: &[u8]) -> String {
    hex(ring::digest::digest(&ring::digest::SHA256, bytes).as_ref())
}

fn any(_: &str) -> bool {
    true
}

fn not_evil(u: &str) -> bool {
    !u.contains("/evil")
}

async fn fetch(
    id: &str,
    allow: Allow,
    url: &str,
    partial: &Path,
    body: &[u8],
) -> (Result<(), String>, Vec<Progress>) {
    let seen = Mutex::new(Vec::new());
    let emit = |p| seen.lock().unwrap().push(p);
    let d = Download {
        id,
        kind: "model",
        allow,
        url,
        partial: partial.to_path_buf(),
        size: body.len() as u64,
        sha256: &sha(body),
    };
    let r = download_verified(&LOOPBACK, d, &emit).await;
    (r, seen.into_inner().unwrap())
}

#[tokio::test]
async fn download_verifies_resumes_and_refuses() {
    let body = b"0123456789";
    let raw = |head: &str, body: &str| {
        format!(
            "HTTP/1.1 {head}\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
            body.len()
        )
    };
    let srv = serve(vec![
        (
            "GET /f",
            response(200, "application/octet-stream", "0123456789"),
        ),
        ("GET /r", raw("302 X\r\nlocation: /f", "")),
        ("GET /to-evil", raw("302 X\r\nlocation: /evil", "")),
        (
            "GET /part",
            raw("206 X\r\ncontent-range: bytes 3-9/10", "3456789"),
        ),
        (
            "GET /bad",
            response(200, "application/octet-stream", "0123456780"),
        ),
    ]);
    let o = &srv.origin;
    let dir = temp_dir("dl");
    let partial = dir.join("sub").join("m.gguf.partial");

    let (r, seen) = fetch("t-full", any, &format!("{o}/r"), &partial, body).await;
    assert_eq!(r, Ok(()));
    assert_eq!(std::fs::read(&partial).unwrap(), body);
    let phases: Vec<_> = seen.iter().map(|p| (p.phase, p.completed)).collect();
    assert_eq!(phases.first(), Some(&("download", 10)));
    assert_eq!(phases.last(), Some(&("verify", 10)));

    std::fs::write(&partial, b"012").unwrap();
    let (r, _) = fetch("t-resume", any, &format!("{o}/part"), &partial, body).await;
    assert_eq!(r, Ok(()));
    assert_eq!(std::fs::read(&partial).unwrap(), body);
    assert!(srv
        .seen
        .lock()
        .unwrap()
        .iter()
        .any(|l| l.starts_with("GET /part")));

    // A server that ignores Range restarts the file.
    std::fs::write(&partial, b"xyz").unwrap();
    let (r, _) = fetch("t-restart", any, &format!("{o}/f"), &partial, body).await;
    assert_eq!(r, Ok(()));
    assert_eq!(std::fs::read(&partial).unwrap(), body);

    // A complete partial is only verified.
    let before = srv.seen.lock().unwrap().len();
    let (r, _) = fetch("t-done", any, &format!("{o}/f"), &partial, body).await;
    assert_eq!((r, srv.seen.lock().unwrap().len()), (Ok(()), before));

    std::fs::remove_file(&partial).unwrap();
    let (r, _) = fetch("t-bad", any, &format!("{o}/bad"), &partial, body).await;
    assert_eq!(
        r.unwrap_err(),
        "Downloaded file does not match its published SHA-256; it was discarded."
    );
    assert!(!partial.exists());

    let (r, _) = fetch("t-404", any, &format!("{o}/missing"), &partial, body).await;
    assert_eq!(r.unwrap_err(), "Download failed (404).");

    let host = o.trim_start_matches("http://");
    let (r, _) = fetch("t-hop", not_evil, &format!("{o}/to-evil"), &partial, body).await;
    assert_eq!(r.unwrap_err(), format!("Refusing to download from {host}."));
    let (r, _) = fetch("t-host", github, &format!("{o}/f"), &partial, body).await;
    assert_eq!(r.unwrap_err(), format!("Refusing to download from {host}."));
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test]
async fn download_can_be_cancelled() {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}/slow", listener.local_addr().unwrap());
    // Accept and never answer.
    std::thread::spawn(move || {
        let _held: Vec<_> = listener.incoming().take(1).collect();
        std::thread::sleep(Duration::from_secs(30));
    });
    let dir = temp_dir("cancel");
    let partial = dir.join("x.partial");
    let task =
        tokio::spawn(async move { fetch("laya-en-q8", any, &url, &partial, b"abc").await.0 });
    tokio::time::sleep(Duration::from_millis(200)).await;
    local_cancel("laya-en-q8".into()).await.unwrap();
    assert_eq!(task.await.unwrap(), Err(CANCELLED.into()));
    assert_eq!(
        local_cancel("../x".into()).await,
        Err("Unknown local model.".into())
    );
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test]
async fn cancelled_start_does_not_wedge_starting_state() {
    let dir = temp_dir("cancel-start");
    let held = START.lock().await;
    let task = tokio::spawn(async move { start(&dir, "laya-en-q8").await });
    tokio::time::sleep(Duration::from_millis(50)).await;
    // Before START is acquired, status must not report "starting".
    assert!(status().is_empty());
    task.abort();
    let _ = task.await;
    drop(held);
    assert!(status().is_empty());
}

#[tokio::test]
async fn installed_remove_and_runtime_lookup() {
    let dir = temp_dir("inst");
    let e = find_entry("laya-en-q8").unwrap();
    std::fs::create_dir_all(model_file(&dir, e).parent().unwrap()).unwrap();
    std::fs::write(model_file(&dir, e), b"gguf").unwrap();
    std::fs::create_dir_all(models_root(&dir).join("stranger")).unwrap();
    let want = InstalledModel {
        catalog_id: "laya-en-q8",
        file: "Laya-Q8_0.gguf",
        size_bytes: 4,
    };
    assert_eq!(installed(&dir), [want]);
    assert_eq!(remove(&dir, "laya-en-q8"), Ok(vec![]));
    assert_eq!(remove(&dir, "nope").unwrap_err(), "Unknown local model.");

    assert_eq!(
        start(&dir, "nope").await.err().unwrap(),
        "Unknown local model."
    );
    assert_eq!(start(&dir, "clef").await.err().unwrap(), CLEF);
    if !is_root() {
        assert_eq!(
            start(&dir, "laya-en-q8").await.err().unwrap(),
            "The model is not downloaded yet."
        );
    }
    assert!(model_install(&dir, "laya-en-q8", &|_| {})
        .await
        .unwrap_err()
        .contains("plan first"));

    if std::env::var_os("SAILOR_LLAMA_SERVER").is_none() {
        let root = runtime_root(&dir);
        std::fs::create_dir_all(root.join("b100")).unwrap();
        std::fs::write(root.join("b100").join(EXE), b"").unwrap();
        std::fs::create_dir_all(root.join("b200").join("build").join("bin")).unwrap();
        std::fs::write(root.join("b200").join("build").join("bin").join(EXE), b"").unwrap();
        std::fs::write(
            root.join("b200").join("manifest.json"),
            r#"{"includesSystemOne":true}"#,
        )
        .unwrap();
        std::fs::create_dir_all(root.join("b9999")).unwrap(); // no binary: skipped
        let rt = runtime(&dir).await;
        assert_eq!(
            (rt.source, rt.version.as_deref()),
            ("managed", Some("b200"))
        );
        assert_eq!(rt.supports_system_one, json!(true));
        assert!(rt.path.unwrap().ends_with(EXE));
    }
    let _ = std::fs::remove_dir_all(dir);
}

#[cfg(unix)]
#[test]
fn terminate_reaches_the_whole_tree() {
    let args = ["-c".to_string(), "sleep 30 & echo $!; wait".to_string()];
    let mut child = spawn_server(Path::new("/bin/sh"), &args, "k").unwrap();
    let mut out = child.stdout.take().unwrap();
    let mut buf = [0; 32];
    let n = out.read(&mut buf).unwrap();
    let grandchild: i32 = String::from_utf8_lossy(&buf[..n]).trim().parse().unwrap();
    terminate(&child, false);
    assert!(!child.wait().unwrap().success());
    // SAFETY: signal 0 only probes whether the pid still exists.
    let gone = (0..50).any(|_| {
        std::thread::sleep(Duration::from_millis(20));
        (unsafe { libc::kill(grandchild, 0) }) != 0
    });
    assert!(gone, "grandchild {grandchild} survived");
}
