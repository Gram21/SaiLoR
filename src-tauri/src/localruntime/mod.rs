// [impl->req~llm-700~1]
//! `local:*` (electron/localRuntime.ts, localRuntimeUtil.ts, localRuntimeIpc.ts): finds or
//! installs llama.cpp's `llama-server`, downloads decision-model files, and runs one server
//! per model on 127.0.0.1.
//!
//! Trust model: the renderer only names a catalog id. URLs, file paths and the executable are
//! decided here; every download is hash-verified against a digest the host itself publishes
//! (GitHub asset digest / Hugging Face LFS oid), and a download only starts after the matching
//! plan was produced (and shown to the user for consent) in this session.

mod catalog;
mod commands;
mod download;
mod install;
mod server;
#[cfg(test)]
mod tests;

pub use commands::*;
#[cfg(test)]
pub(crate) use server::START;
pub(crate) use server::{endpoint, stop_all};

use crate::authz::{err, lock};
use catalog::Entry;
use install::{ModelPlan, RuntimePlan};
use server::{RingLog, Running};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, LazyLock, Mutex, MutexGuard};
use tauri::Manager;

const EXE: &str = if cfg!(windows) {
    "llama-server.exe"
} else {
    "llama-server"
};

// [impl->req~plt-390~1]
pub(crate) const DATA_DIR_NAME: &str = ".sailor";

#[derive(Default)]
struct Shared {
    runtime_plan: Option<RuntimePlan>,
    model_plans: HashMap<&'static str, ModelPlan>,
    servers: HashMap<&'static str, Arc<Running>>,
    starting: HashSet<&'static str>,
    logs: HashMap<&'static str, Arc<Mutex<RingLog>>>,
}

static STATE: LazyLock<Mutex<Shared>> = LazyLock::new(Default::default);

fn state() -> MutexGuard<'static, Shared> {
    lock(&STATE)
}

fn runtime_root(dir: &Path) -> PathBuf {
    dir.join("local-runtime").join("llama.cpp")
}

fn models_root(dir: &Path) -> PathBuf {
    dir.join("local-models")
}

fn model_file(dir: &Path, e: &Entry) -> PathBuf {
    models_root(dir).join(e.id).join(e.hf_file)
}

fn partial_of(dest: &Path) -> PathBuf {
    let mut p = dest.as_os_str().to_owned();
    p.push(".partial");
    p.into()
}

fn display(p: &Path) -> String {
    p.to_string_lossy().into_owned()
}

// [impl->req~plt-390~1]
/// `~/.sailor`: AI provider settings, local runtime and local models.
pub(crate) fn data_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().home_dir().map_err(err)?.join(DATA_DIR_NAME);
    if !dir.exists() {
        std::fs::create_dir_all(&dir).map_err(err)?;
        crate::shell::hide(&dir);
    }
    Ok(dir)
}
