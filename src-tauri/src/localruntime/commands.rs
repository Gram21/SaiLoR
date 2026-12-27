//! Tauri commands for `local:*`.

use super::catalog::id_of;
use super::download::Progress;
use super::install::{
    installed, model_install, model_plan, remove, runtime, runtime_install, runtime_plan,
    InstalledModel, ModelPlan, RuntimePlan, RuntimeStatus,
};
use super::server::{start, status, stop, ServerInfo, ServerStatus};
use super::{data_dir, state};
use crate::authz::lock;
use crate::net;
use crate::proc::blocking;
use tauri::Emitter;

fn emitter(app: &tauri::AppHandle) -> impl Fn(Progress) + Send + Sync + '_ {
    move |p| {
        let _ = app.emit("local:progress", p);
    }
}

#[tauri::command]
pub async fn local_runtime(app: tauri::AppHandle) -> Result<RuntimeStatus, String> {
    Ok(runtime(&data_dir(&app)?).await)
}

#[tauri::command]
pub async fn local_runtime_plan(app: tauri::AppHandle) -> Result<RuntimePlan, String> {
    runtime_plan(&data_dir(&app)?).await
}

#[tauri::command]
pub async fn local_runtime_install(app: tauri::AppHandle) -> Result<RuntimeStatus, String> {
    runtime_install(&data_dir(&app)?, &emitter(&app)).await
}

#[tauri::command]
pub async fn local_model_plan(app: tauri::AppHandle, id: String) -> Result<ModelPlan, String> {
    model_plan(&data_dir(&app)?, id_of(&id)?).await
}

#[tauri::command]
pub async fn local_model_install(
    app: tauri::AppHandle,
    id: String,
) -> Result<InstalledModel, String> {
    model_install(&data_dir(&app)?, id_of(&id)?, &emitter(&app)).await
}

#[tauri::command]
pub async fn local_cancel(id: String) -> Result<(), String> {
    let id = if id == "runtime" {
        "runtime"
    } else {
        id_of(&id)?
    };
    net::abort(&format!("local:{id}"));
    Ok(())
}

#[tauri::command]
pub async fn local_installed(app: tauri::AppHandle) -> Result<Vec<InstalledModel>, String> {
    let dir = data_dir(&app)?;
    blocking(move || Ok(installed(&dir))).await
}

#[tauri::command]
pub async fn local_remove(
    app: tauri::AppHandle,
    id: String,
) -> Result<Vec<InstalledModel>, String> {
    let dir = data_dir(&app)?;
    blocking(move || remove(&dir, &id)).await
}

#[tauri::command]
pub async fn local_start(app: tauri::AppHandle, id: String) -> Result<ServerInfo, String> {
    Ok(start(&data_dir(&app)?, id_of(&id)?).await?.info.clone())
}

#[tauri::command]
pub async fn local_stop(id: String) -> Result<(), String> {
    stop(id_of(&id)?);
    Ok(())
}

#[tauri::command]
pub async fn local_status() -> Vec<ServerStatus> {
    status()
}

#[tauri::command]
pub async fn local_logs(id: String) -> Result<Vec<String>, String> {
    let id = id_of(&id)?;
    Ok(state()
        .logs
        .get(id)
        .map(|l| lock(l).all())
        .unwrap_or_default())
}
