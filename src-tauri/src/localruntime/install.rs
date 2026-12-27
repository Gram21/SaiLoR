//! Discovery, planning, installation, and removal of the llama.cpp runtime and local models.

use super::catalog::{
    find_entry, id_of, is_release_tag, parse_digest, parse_hf_file, parse_version,
    require_available, select_asset, GhAsset,
};
use super::download::{download_verified, get_json, github, huggingface, Download, Emit, Progress};
use super::server::stop;
use super::{display, model_file, models_root, partial_of, runtime_root, state, EXE};
use crate::authz::err;
use crate::net;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::time::Duration;

const GH: &str = "https://api.github.com/repos/ggml-org/llama.cpp";
/// llama.cpp commit that added `POST /v1/systemone` (PR #29818). A release includes the route iff it contains this commit.
const SYSTEMONE_COMMIT: &str = "a4cb4c61fd9d9c2066c7c1747821d3d65b8943bd";

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeStatus {
    pub(super) found: bool,
    pub(super) source: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) version: Option<String>,
    /// `true`, `false` or `"unknown"`.
    pub(super) supports_system_one: Value,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RuntimePlan {
    tag: String,
    asset_name: String,
    url: String,
    size_bytes: u64,
    sha256: String,
    backend: &'static str,
    includes_system_one: Value,
    license: &'static str,
    source: &'static str,
    destination: String,
    disk_free_bytes: i64,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ModelPlan {
    catalog_id: &'static str,
    repo: &'static str,
    file: &'static str,
    url: String,
    size_bytes: u64,
    sha256: String,
    license: &'static str,
    destination: String,
    disk_free_bytes: i64,
    resume_from: u64,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct InstalledModel {
    pub(super) catalog_id: &'static str,
    pub(super) file: &'static str,
    pub(super) size_bytes: u64,
}

fn find_binary(dir: &Path, depth: u32) -> Option<PathBuf> {
    let entries: Vec<_> = std::fs::read_dir(dir).ok()?.flatten().collect();
    if let Some(e) = entries
        .iter()
        .find(|e| e.file_name() == EXE && e.file_type().is_ok_and(|t| t.is_file()))
    {
        return Some(e.path());
    }
    if depth >= 2 {
        return None;
    }
    entries
        .iter()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
        .find_map(|e| find_binary(&e.path(), depth + 1))
}

/// stdout and stderr of a tool with a time limit (killed when it runs over).
async fn run_tool(cmd: &Path, args: &[&str], limit: Duration) -> Result<String, String> {
    let o = crate::proc::run_with_timeout(cmd, args, limit).await?;
    let text = format!(
        "{}\n{}",
        String::from_utf8_lossy(&o.stdout),
        String::from_utf8_lossy(&o.stderr)
    );
    if o.status.success() {
        Ok(text)
    } else {
        Err(text)
    }
}

async fn version_of(bin: &Path) -> Option<String> {
    let out = run_tool(bin, &["--version"], Duration::from_secs(10)).await;
    parse_version(&out.unwrap_or_else(|e| e))
}

fn find_system() -> Option<PathBuf> {
    let home = std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .unwrap_or_default();
    let path = std::env::var_os("PATH").unwrap_or_default();
    std::env::split_paths(&path)
        .chain(
            ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"]
                .into_iter()
                .map(PathBuf::from),
        )
        .chain([PathBuf::from(home).join(".local").join("bin")])
        .filter(|d| !d.as_os_str().is_empty())
        .map(|d| d.join(EXE))
        .find(|f| f.is_file())
}

pub(super) async fn runtime(dir: &Path) -> RuntimeStatus {
    let system = |path: &Path, version| RuntimeStatus {
        found: true,
        source: "system",
        path: Some(display(path)),
        version,
        supports_system_one: json!("unknown"),
    };
    // ponytail: a user-set path comes only from this env var, never from the renderer, which would be arbitrary exec.
    if let Some(p) = std::env::var_os("SAILOR_LLAMA_SERVER").map(PathBuf::from) {
        if p.is_file() {
            return system(&p, version_of(&p).await);
        }
    }
    let root = runtime_root(dir);
    let mut tags: Vec<(u64, String)> = std::fs::read_dir(&root)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| e.file_name().into_string().ok())
        .filter(|t| is_release_tag(t))
        .map(|t| (t[1..].parse().unwrap_or(0), t))
        .collect();
    tags.sort_by_key(|t| std::cmp::Reverse(t.0));
    for (_, tag) in tags {
        let Some(bin) = find_binary(&root.join(&tag), 0) else {
            continue;
        };
        let manifest: Value = std::fs::read_to_string(root.join(&tag).join("manifest.json"))
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();
        let includes = &manifest["includesSystemOne"];
        return RuntimeStatus {
            found: true,
            source: "managed",
            path: Some(display(&bin)),
            version: Some(tag),
            supports_system_one: if includes.is_boolean() {
                includes.clone()
            } else {
                json!("unknown")
            },
        };
    }
    if let Some(sys) = find_system() {
        return system(&sys, version_of(&sys).await);
    }
    RuntimeStatus {
        found: false,
        source: "none",
        path: None,
        version: None,
        supports_system_one: json!("unknown"),
    }
}

async fn includes_route(tag: &str) -> Value {
    let url = format!("{GH}/compare/{SYSTEMONE_COMMIT}...{tag}");
    match get_json(&net::NO_REDIRECT, github, &url).await {
        Ok(j) => json!(j["status"] == "ahead" || j["status"] == "identical"),
        Err(_) => json!("unknown"),
    }
}

#[derive(Deserialize)]
struct Release {
    #[serde(default)]
    tag_name: String,
    #[serde(default)]
    draft: bool,
    #[serde(default)]
    assets: Vec<GhAsset>,
}

// [impl->req~llm-701~1]
pub(super) async fn runtime_plan(dir: &Path) -> Result<RuntimePlan, String> {
    let hw = crate::hardware::probe(dir).await;
    // `releases/latest` points at an unrelated tag stream; the b<N> builds are the pre-releases listed here.
    let releases = get_json(
        &net::NO_REDIRECT,
        github,
        &format!("{GH}/releases?per_page=15"),
    )
    .await?;
    let releases: Vec<Release> = serde_json::from_value(releases).map_err(err)?;
    for r in releases {
        if r.draft || !is_release_tag(&r.tag_name) {
            continue;
        }
        let Some((asset, backend)) = select_asset(
            &r.assets,
            &r.tag_name,
            hw.platform,
            hw.arch,
            hw.recommended_backend,
        ) else {
            continue;
        };
        // Assets still uploading, or no published digest: skip, never guess.
        let Some(sha256) = parse_digest(asset.digest.as_deref()) else {
            continue;
        };
        let plan = RuntimePlan {
            asset_name: asset.name.clone(),
            url: asset.browser_download_url.clone(),
            size_bytes: asset.size,
            sha256,
            backend,
            includes_system_one: includes_route(&r.tag_name).await,
            license: "MIT",
            source: "github.com/ggml-org/llama.cpp",
            destination: display(&runtime_root(dir).join(&r.tag_name)),
            disk_free_bytes: hw.disk_free_bytes,
            tag: r.tag_name,
        };
        state().runtime_plan = Some(plan.clone());
        return Ok(plan);
    }
    Err("No llama.cpp release with a verifiable build for this machine was found.".into())
}

async fn extract(archive: &Path, into: &Path) -> Result<(), String> {
    // bsdtar reads .tar.gz and .zip; on Windows use the system one (a PATH `tar` may be GNU tar, which cannot read zip).
    let tar = if cfg!(windows) {
        PathBuf::from(std::env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into()))
            .join("System32")
            .join("tar.exe")
    } else {
        PathBuf::from("tar")
    };
    let (a, i) = (display(archive), display(into));
    run_tool(&tar, &["-xf", &a, "-C", &i], Duration::from_secs(120))
        .await
        .map(drop)
        .map_err(|e| format!("Could not extract the runtime: {}", e.trim()))
}

async fn install_into(plan: &RuntimePlan, partial: &Path, tmp: &Path) -> Result<(), String> {
    std::fs::create_dir_all(tmp).map_err(err)?;
    extract(partial, tmp).await?;
    let bin = find_binary(tmp, 0).ok_or("The archive contains no llama-server.")?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&bin, std::fs::Permissions::from_mode(0o755)).map_err(err)?;
    }
    if version_of(&bin).await.is_none() {
        return Err("The downloaded llama-server does not run on this machine.".into());
    }
    let manifest = json!({ "tag": plan.tag, "backend": plan.backend, "includesSystemOne": plan.includes_system_one });
    std::fs::write(tmp.join("manifest.json"), manifest.to_string()).map_err(err)?;
    let dest = Path::new(&plan.destination);
    let _ = std::fs::remove_dir_all(dest);
    std::fs::rename(tmp, dest).map_err(err)
}

// [impl->req~llm-701~1]
pub(super) async fn runtime_install(dir: &Path, emit: Emit<'_>) -> Result<RuntimeStatus, String> {
    let plan = state()
        .runtime_plan
        .clone()
        .ok_or("Review the runtime download plan first.")?;
    if plan.includes_system_one == json!(false) {
        return Err(format!("The newest llama.cpp release ({}) does not include the System One route yet. Try again later.", plan.tag));
    }
    let root = runtime_root(dir);
    let partial = root
        .join(".downloads")
        .join(format!("{}.partial", plan.asset_name));
    let d = Download {
        id: "runtime",
        kind: "runtime",
        allow: github,
        url: &plan.url,
        partial: partial.clone(),
        size: plan.size_bytes,
        sha256: &plan.sha256,
    };
    download_verified(&net::NO_REDIRECT, d, emit).await?;
    let step = |phase| {
        emit(Progress {
            id: "runtime".into(),
            kind: "runtime",
            completed: plan.size_bytes,
            total: plan.size_bytes,
            phase,
        })
    };
    step("extract");
    let tmp = root.join(format!(".tmp-{}", plan.tag));
    let _ = std::fs::remove_dir_all(&tmp);
    let r = install_into(&plan, &partial, &tmp).await;
    let _ = std::fs::remove_dir_all(&tmp);
    let _ = std::fs::remove_file(&partial);
    r?;
    for e in std::fs::read_dir(&root).map_err(err)?.flatten() {
        let name = e.file_name();
        let name = name.to_string_lossy();
        if is_release_tag(&name) && name != plan.tag {
            let _ = std::fs::remove_dir_all(e.path());
        }
    }
    step("done");
    Ok(runtime(dir).await)
}

async fn disk_free(dir: &Path) -> i64 {
    let dir = dir.to_path_buf();
    tokio::task::spawn_blocking(move || crate::hardware::disk_free(&dir))
        .await
        .unwrap_or(-1)
}

// [impl->req~llm-701~1]
pub(super) async fn model_plan(dir: &Path, id: &str) -> Result<ModelPlan, String> {
    let e = require_available(id)?;
    let info = get_json(
        &net::NO_REDIRECT,
        huggingface,
        &format!("https://huggingface.co/api/models/{}", e.hf_repo),
    )
    .await?;
    let rev = info["sha"]
        .as_str()
        .filter(|s| s.len() == 40 && s.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')))
        .ok_or("Could not resolve the model revision.")?;
    let tree = get_json(
        &net::NO_REDIRECT,
        huggingface,
        &format!("https://huggingface.co/api/models/{}/tree/{rev}", e.hf_repo),
    )
    .await?;
    let (size, sha256) = parse_hf_file(&tree, e.hf_file)
        .ok_or("Hugging Face lists no verifiable checksum for this model file.")?;
    let dest = model_file(dir, e);
    let plan = ModelPlan {
        catalog_id: e.id,
        repo: e.hf_repo,
        file: e.hf_file,
        url: format!(
            "https://huggingface.co/{}/resolve/{rev}/{}",
            e.hf_repo, e.hf_file
        ),
        size_bytes: size,
        sha256,
        license: e.license,
        destination: display(&dest),
        disk_free_bytes: disk_free(dir).await,
        resume_from: std::fs::metadata(partial_of(&dest)).map_or(0, |m| m.len()),
    };
    state().model_plans.insert(e.id, plan.clone());
    Ok(plan)
}

// [impl->req~llm-701~1]
pub(super) async fn model_install(
    dir: &Path,
    id: &str,
    emit: Emit<'_>,
) -> Result<InstalledModel, String> {
    let e = require_available(id)?;
    let plan = state()
        .model_plans
        .get(e.id)
        .cloned()
        .ok_or("Review the model download plan first.")?;
    if plan.disk_free_bytes >= 0
        && (plan.disk_free_bytes as u64) < plan.size_bytes.saturating_sub(plan.resume_from)
    {
        return Err("Not enough free disk space.".into());
    }
    let dest = model_file(dir, e);
    let d = Download {
        id: e.id,
        kind: "model",
        allow: huggingface,
        url: &plan.url,
        partial: partial_of(&dest),
        size: plan.size_bytes,
        sha256: &plan.sha256,
    };
    download_verified(&net::NO_REDIRECT, d, emit).await?;
    std::fs::rename(partial_of(&dest), &dest).map_err(err)?;
    emit(Progress {
        id: e.id.into(),
        kind: "model",
        completed: plan.size_bytes,
        total: plan.size_bytes,
        phase: "done",
    });
    Ok(InstalledModel {
        catalog_id: e.id,
        file: e.hf_file,
        size_bytes: plan.size_bytes,
    })
}

pub(super) fn installed(dir: &Path) -> Vec<InstalledModel> {
    std::fs::read_dir(models_root(dir))
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|d| find_entry(&d.file_name().to_string_lossy()))
        .filter_map(|e| {
            let m = std::fs::metadata(model_file(dir, e)).ok()?;
            m.is_file().then_some(InstalledModel {
                catalog_id: e.id,
                file: e.hf_file,
                size_bytes: m.len(),
            })
        })
        .collect()
}

pub(super) fn remove(dir: &Path, id: &str) -> Result<Vec<InstalledModel>, String> {
    let id = id_of(id)?;
    stop(id);
    let _ = std::fs::remove_dir_all(models_root(dir).join(id));
    Ok(installed(dir))
}
