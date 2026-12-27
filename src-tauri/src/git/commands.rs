//! Tauri commands for `git:*`, dispatched onto the blocking thread pool.

use super::branch::{
    branch_create, branch_delete, branch_switch_abort, branch_switch_begin, branch_switch_finish,
    branches, checkout,
};
use super::merge::{merge_begin, merge_preview, pull_abort, pull_begin, pull_finish, undo_merge};
use super::parse::StashEntry;
use super::runner::GitRun;
use super::setup::{apply_repo_setup, background_fetch, repo_setup_status};
use super::snapshot::{
    annotation_authors, clone, commit, commit_partial, discard_file, head_content, info,
    last_commit_message, log_begin, log_diff, probe, push, status, working_content, write_working,
    Contents, Snapshot,
};
use super::stash::{stash_branch, stash_drop, stash_list, stash_push, stash_restore};
use crate::authz::err;
use crate::proc::{blocking, blocking_session};
use crate::project::Opened;
use serde_json::Value;
use tauri::AppHandle;
use tauri_plugin_dialog::DialogExt;

// [impl->req~git-10~1]
#[tauri::command]
pub async fn git_probe() -> Result<Value, String> {
    blocking(|| Ok(probe())).await
}

#[tauri::command]
pub async fn git_pick_clone_dir(app: AppHandle) -> Result<Option<String>, String> {
    blocking(move || {
        app.dialog()
            .file()
            .set_title("Choose where to clone the repository")
            .set_can_create_directories(true)
            .blocking_pick_folder()
            .map(|p| p.into_path().map(|p| p.display().to_string()).map_err(err))
            .transpose()
    })
    .await
}

#[tauri::command]
pub async fn git_clone(app: AppHandle, url: String, dest: String) -> Result<Value, String> {
    blocking_session(app, move |s| Ok(clone(s, &url, &dest))).await
}

// [impl->req~git-100~1]
#[tauri::command]
pub async fn git_pick_project_in(app: AppHandle, dir: String) -> Result<Option<String>, String> {
    blocking(move || {
        app.dialog()
            .file()
            .set_title("Open SLR project")
            .set_directory(&dir)
            .add_filter("SLR project", &["json"])
            .blocking_pick_file()
            .map(|p| p.into_path().map(|p| p.display().to_string()).map_err(err))
            .transpose()
    })
    .await
}

#[tauri::command]
pub async fn git_info(app: AppHandle, project_path: String) -> Result<Option<Value>, String> {
    blocking_session(app, move |s| Ok(info(s, &project_path))).await
}

#[tauri::command]
pub async fn git_status(app: AppHandle, root: String) -> Result<Value, String> {
    blocking_session(app, move |s| status(s, &root)).await
}

#[tauri::command]
pub async fn git_commit(
    app: AppHandle,
    root: String,
    paths: Vec<String>,
    message: String,
    amend: bool,
) -> Result<GitRun, String> {
    blocking_session(app, move |s| commit(s, &root, &paths, &message, amend)).await
}

#[tauri::command]
pub async fn git_last_commit_message(
    app: AppHandle,
    root: String,
) -> Result<Option<String>, String> {
    blocking_session(app, move |s| last_commit_message(s, &root)).await
}

#[tauri::command]
pub async fn git_push(app: AppHandle, root: String) -> Result<GitRun, String> {
    blocking_session(app, move |s| push(s, &root)).await
}

#[tauri::command]
pub async fn git_pull_begin(
    app: AppHandle,
    root: String,
    rel_path: String,
) -> Result<Value, String> {
    blocking_session(app, move |s| pull_begin(s, &root, &rel_path)).await
}

#[tauri::command]
pub async fn git_pull_finish(
    app: AppHandle,
    root: String,
    rel_path: String,
    working: Contents,
) -> Result<GitRun, String> {
    blocking_session(app, move |s| pull_finish(s, &root, &rel_path, &working)).await
}

#[tauri::command]
pub async fn git_pull_abort(app: AppHandle, root: String) -> Result<GitRun, String> {
    blocking_session(app, move |s| pull_abort(s, &root)).await
}

#[tauri::command]
pub async fn git_merge_begin(
    app: AppHandle,
    root: String,
    rel_path: String,
    r#ref: String,
) -> Result<Value, String> {
    blocking_session(app, move |s| merge_begin(s, &root, &rel_path, &r#ref)).await
}

#[tauri::command]
pub async fn git_merge_preview(
    app: AppHandle,
    root: String,
    rel_path: String,
    r#ref: Option<String>,
) -> Result<Value, String> {
    blocking_session(app, move |s| {
        merge_preview(s, &root, &rel_path, r#ref.as_deref())
    })
    .await
}

#[tauri::command]
pub async fn git_undo_merge(
    app: AppHandle,
    root: String,
    rel_path: String,
) -> Result<GitRun, String> {
    blocking_session(app, move |s| undo_merge(s, &root, &rel_path)).await
}

#[tauri::command]
pub async fn git_log_begin(
    app: AppHandle,
    root: String,
    rel_path: String,
) -> Result<Value, String> {
    blocking_session(app, move |s| log_begin(s, &root, &rel_path)).await
}

#[tauri::command]
pub async fn git_log_diff(
    app: AppHandle,
    root: String,
    rel_path: String,
    rev: String,
) -> Result<Value, String> {
    blocking_session(app, move |s| log_diff(s, &root, &rel_path, &rev)).await
}

#[tauri::command]
pub async fn git_annotation_authors(
    app: AppHandle,
    root: String,
    rel_path: String,
) -> Result<Value, String> {
    blocking_session(app, move |s| annotation_authors(s, &root, &rel_path)).await
}

#[tauri::command]
pub async fn git_repo_setup_status(
    app: AppHandle,
    root: String,
    rel_path: String,
) -> Result<Value, String> {
    blocking_session(app, move |s| repo_setup_status(s, &root, &rel_path)).await
}

#[tauri::command]
pub async fn git_apply_repo_setup(
    app: AppHandle,
    root: String,
    rel_path: String,
) -> Result<GitRun, String> {
    blocking_session(app, move |s| apply_repo_setup(s, &root, &rel_path)).await
}

#[tauri::command]
pub async fn git_background_fetch(app: AppHandle, root: String) -> Result<Value, String> {
    blocking_session(app, move |s| background_fetch(s, &root)).await
}

#[tauri::command]
pub async fn git_stash_list(app: AppHandle, root: String) -> Result<Vec<StashEntry>, String> {
    blocking_session(app, move |s| stash_list(s, &root)).await
}

#[tauri::command]
pub async fn git_stash_push(
    app: AppHandle,
    root: String,
    rel_path: String,
    message: Option<String>,
) -> Result<GitRun, String> {
    blocking_session(app, move |s| {
        stash_push(s, &root, &rel_path, message.as_deref().unwrap_or(""))
    })
    .await
}

#[tauri::command]
pub async fn git_stash_restore(
    app: AppHandle,
    root: String,
    rel_path: String,
    sha: String,
) -> Result<Value, String> {
    blocking_session(app, move |s| stash_restore(s, &root, &rel_path, &sha)).await
}

#[tauri::command]
pub async fn git_stash_drop(app: AppHandle, root: String, sha: String) -> Result<GitRun, String> {
    blocking_session(app, move |s| stash_drop(s, &root, &sha)).await
}

#[tauri::command]
pub async fn git_stash_branch(
    app: AppHandle,
    root: String,
    rel_path: String,
    sha: String,
    branch: String,
) -> Result<GitRun, String> {
    blocking_session(app, move |s| {
        stash_branch(s, &root, &rel_path, &sha, &branch)
    })
    .await
}

#[tauri::command]
pub async fn git_branches(app: AppHandle, root: String) -> Result<Vec<Value>, String> {
    blocking_session(app, move |s| branches(s, &root)).await
}

#[tauri::command]
pub async fn git_branch_create(
    app: AppHandle,
    root: String,
    name: String,
) -> Result<GitRun, String> {
    blocking_session(app, move |s| branch_create(s, &root, &name)).await
}

#[tauri::command]
pub async fn git_branch_delete(
    app: AppHandle,
    root: String,
    branch: String,
) -> Result<GitRun, String> {
    blocking_session(app, move |s| branch_delete(s, &root, &branch)).await
}

#[tauri::command]
pub async fn git_checkout(app: AppHandle, root: String, branch: String) -> Result<GitRun, String> {
    blocking_session(app, move |s| checkout(s, &root, &branch)).await
}

#[tauri::command]
pub async fn git_branch_switch_begin(
    app: AppHandle,
    root: String,
    rel_path: String,
    branch: String,
) -> Result<Value, String> {
    blocking_session(app, move |s| {
        branch_switch_begin(s, &root, &rel_path, &branch)
    })
    .await
}

#[tauri::command]
pub async fn git_branch_switch_finish(
    app: AppHandle,
    root: String,
    rel_path: String,
    resolved: Contents,
) -> Result<GitRun, String> {
    blocking_session(app, move |s| {
        branch_switch_finish(s, &root, &rel_path, &resolved)
    })
    .await
}

#[tauri::command]
pub async fn git_branch_switch_abort(
    app: AppHandle,
    root: String,
    source_branch: String,
) -> Result<GitRun, String> {
    blocking_session(app, move |s| branch_switch_abort(s, &root, &source_branch)).await
}

#[tauri::command]
pub async fn git_head_content(
    app: AppHandle,
    root: String,
    rel_path: String,
) -> Result<Option<Snapshot>, String> {
    blocking_session(app, move |s| head_content(s, &root, &rel_path)).await
}

#[tauri::command]
pub async fn git_working_content(
    app: AppHandle,
    root: String,
    rel_path: String,
) -> Result<Option<Opened>, String> {
    blocking_session(app, move |s| working_content(s, &root, &rel_path)).await
}

#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn git_commit_partial(
    app: AppHandle,
    root: String,
    rel_path: String,
    committed: Contents,
    working: Contents,
    other_paths: Vec<String>,
    message: String,
    amend: bool,
) -> Result<GitRun, String> {
    blocking_session(app, move |s| {
        commit_partial(
            s,
            &root,
            &rel_path,
            &committed,
            &working,
            &other_paths,
            &message,
            amend,
        )
    })
    .await
}

#[tauri::command]
pub async fn git_write_working(
    app: AppHandle,
    root: String,
    rel_path: String,
    working: Contents,
) -> Result<GitRun, String> {
    blocking_session(app, move |s| write_working(s, &root, &rel_path, &working)).await
}

#[tauri::command]
pub async fn git_discard_file(
    app: AppHandle,
    root: String,
    rel_path: String,
    project_rel_path: String,
) -> Result<GitRun, String> {
    blocking_session(app, move |s| {
        discard_file(s, &root, &rel_path, &project_rel_path)
    })
    .await
}
