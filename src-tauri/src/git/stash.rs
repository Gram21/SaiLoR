//! Stash operations (src/git/stashOps.ts) and branch-switch carry-over helpers.

use super::parse::{
    annotations_rel_dir, merge_blocking_paths, own_annotation_paths_in, parse_porcelain,
    parse_stash_list, project_rel_dir, StashEntry, MANUAL_STASH_PREFIX, STASH_LIST_FORMAT,
};
use super::runner::{error, error_text, git, git_owned, status_changes, GitRun};
use super::validate::{assert_ref, assert_rel_path, assert_root, assert_sha};
use crate::authz::{err, Session};
use crate::paths::js_trim;
use crate::project::read_lossy;
use serde_json::{json, Value};
use std::path::Path;
use std::sync::Mutex;

fn list_stashes(root: &Path) -> Vec<StashEntry> {
    let r = git(
        root,
        &["stash", "list", &format!("--format={STASH_LIST_FORMAT}")],
    );
    if r.ok {
        parse_stash_list(&r.stdout)
    } else {
        vec![]
    }
}

// [impl->req~git-480~1]
fn resolve_stash_ref(root: &Path, sha: &str) -> Option<String> {
    list_stashes(root)
        .into_iter()
        .find(|e| e.sha == sha)
        .map(|e| e.stash_ref)
}

// [impl->req~git-440~1]
fn push_stash(root: &Path, rel_path: &str, raw: &Value, message: &str) -> GitRun {
    let st = status_changes(root, true);
    if !st.ok {
        return st;
    }
    let changes = parse_porcelain(&st.stdout);
    let mut paths: Vec<String> = changes
        .iter()
        .filter(|c| c.path == rel_path)
        .map(|c| c.path.clone())
        .collect();
    paths.extend(own_annotation_paths_in(
        &changes,
        &annotations_rel_dir(rel_path, raw),
        raw,
    ));
    if paths.is_empty() {
        return GitRun::failed("There are no uncommitted changes to this project to stash.");
    }
    let note = match js_trim(message) {
        "" => "stashed from SaiLoR",
        n => n,
    };
    let mut args: Vec<String> = ["stash", "push", "-u", "-m"].map(String::from).into();
    args.push(format!("{MANUAL_STASH_PREFIX}{note}"));
    args.push("--".into());
    args.extend(paths);
    git_owned(root, &args)
}

// [impl->req~git-450~1]
/// `restoreStash`: all or nothing onto a clean tree.
fn restore_stash(root: &Path, sha: &str, dir: &str) -> Value {
    let Some(r) = resolve_stash_ref(root, sha) else {
        return json!({ "kind": "gone" });
    };
    let st = status_changes(root, true);
    if !st.ok {
        return error(error_text(&st));
    }
    let blocking = merge_blocking_paths(&parse_porcelain(&st.stdout), dir);
    if !blocking.is_empty() {
        return json!({ "kind": "dirty", "paths": blocking });
    }
    let apply = git(root, &["stash", "apply", &r]);
    if apply.ok {
        let drop = git(root, &["stash", "drop", &r]);
        return if drop.ok {
            json!({ "kind": "restored" })
        } else {
            json!({ "kind": "restored-kept", "message": error_text(&drop) })
        };
    }
    let after = status_changes(root, false);
    let leftovers = after.ok
        && parse_porcelain(&after.stdout)
            .iter()
            .any(|c| c.code != "??");
    if !leftovers {
        return error(error_text(&apply));
    }
    // [impl->req~git-470~1]
    git(root, &["reset", "--merge"]);
    let untracked = git(
        root,
        &["ls-tree", "-r", "--name-only", "-z", &format!("{r}^3")],
    );
    if untracked.ok {
        let paths: Vec<String> = untracked
            .stdout
            .split('\0')
            .filter(|p| !p.is_empty())
            .map(str::to_string)
            .collect();
        if !paths.is_empty() {
            let mut args: Vec<String> = ["clean", "-f", "-q", "--"].map(String::from).into();
            args.extend(paths);
            git_owned(root, &args);
        }
    }
    json!({ "kind": "conflict" })
}

// [impl->req~git-460~1]
fn drop_stash(root: &Path, sha: &str) -> GitRun {
    match resolve_stash_ref(root, sha) {
        Some(r) => git(root, &["stash", "drop", &r]),
        None => GitRun::failed("That stash no longer exists."),
    }
}

// [impl->req~git-460~1]
fn branch_from_stash(root: &Path, sha: &str, branch: &str, dir: &str) -> GitRun {
    let Some(r) = resolve_stash_ref(root, sha) else {
        return GitRun::failed("That stash no longer exists.");
    };
    let st = status_changes(root, true);
    if !st.ok {
        return st;
    }
    let blocking = merge_blocking_paths(&parse_porcelain(&st.stdout), dir);
    if !blocking.is_empty() {
        return GitRun::failed(format!(
            "Commit or stash these first, so the switch cannot mix two sets of edits:\n{}",
            blocking.join("\n")
        ));
    }
    git(root, &["stash", "branch", branch, &r])
}

// [impl->req~git-350~1]
fn carry_over_ref(root: &Path) -> Option<String> {
    list_stashes(root)
        .into_iter()
        .find(|e| e.origin == "branch-switch")
        .map(|e| e.stash_ref)
}

// [impl->req~git-350~1]
pub(super) fn pop_carry_over(root: &Path) -> GitRun {
    match carry_over_ref(root) {
        Some(r) => git(root, &["stash", "pop", &r]),
        None => GitRun::failed("The stash holding your changes could not be found."),
    }
}

pub(super) fn drop_carry_over(root: &Path) -> GitRun {
    match carry_over_ref(root) {
        Some(r) => git(root, &["stash", "drop", &r]),
        None => GitRun::done(),
    }
}

pub(super) fn stash_list(session: &Mutex<Session>, root: &str) -> Result<Vec<StashEntry>, String> {
    Ok(list_stashes(&assert_root(session, root)?))
}

pub(super) fn stash_push(
    session: &Mutex<Session>,
    root: &str,
    rel_path: &str,
    message: &str,
) -> Result<GitRun, String> {
    let root = assert_root(session, root)?;
    assert_rel_path(rel_path)?;
    let raw = read_lossy(&root.join(rel_path))
        .map_err(err)
        .and_then(|t| serde_json::from_str::<Value>(&t).map_err(err));
    Ok(match raw {
        Ok(raw) => push_stash(&root, rel_path, &raw, message),
        Err(e) => GitRun::failed(format!("The project file could not be read: {e}")),
    })
}

pub(super) fn stash_restore(
    session: &Mutex<Session>,
    root: &str,
    rel_path: &str,
    sha: &str,
) -> Result<Value, String> {
    let root = assert_root(session, root)?;
    assert_rel_path(rel_path)?;
    assert_sha(sha)?;
    Ok(restore_stash(&root, sha, &project_rel_dir(&root, rel_path)))
}

pub(super) fn stash_drop(
    session: &Mutex<Session>,
    root: &str,
    sha: &str,
) -> Result<GitRun, String> {
    let root = assert_root(session, root)?;
    assert_sha(sha)?;
    Ok(drop_stash(&root, sha))
}

pub(super) fn stash_branch(
    session: &Mutex<Session>,
    root: &str,
    rel_path: &str,
    sha: &str,
    branch: &str,
) -> Result<GitRun, String> {
    let root = assert_root(session, root)?;
    assert_rel_path(rel_path)?;
    assert_sha(sha)?;
    assert_ref(branch)?;
    Ok(branch_from_stash(
        &root,
        sha,
        branch,
        &project_rel_dir(&root, rel_path),
    ))
}
