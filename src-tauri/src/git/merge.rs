//! Merge, pull, preview, backup, and undo-merge flows.

use super::parse::{
    merge_blocking_dirty, own_changed_paths, own_matcher, parse_porcelain, project_rel_dir,
};
use super::runner::{
    as_run, detached_refusal, error, error_text, git, git_owned, non_empty, run_git,
    status_changes, GitRun, NETWORK_TIMEOUT,
};
use super::snapshot::{read_at, write_contents, Contents};
use super::validate::{assert_ref, assert_rel_path, assert_root};
use crate::authz::{err, Session};
use crate::project::read_lossy;
use serde_json::{json, Value};
use std::path::Path;
use std::sync::Mutex;

const BACKUP_REFS: &str = "refs/sailor/backup/";
const RESULT_REFS: &str = "refs/sailor/result/";
const BACKUPS_KEPT: usize = 10;
const IN_PROGRESS: [(&str, &str, &str); 5] = [
    ("rebase-merge", "A rebase", "git rebase --abort"),
    ("rebase-apply", "A rebase", "git rebase --abort"),
    ("MERGE_HEAD", "A merge", "git merge --abort"),
    (
        "CHERRY_PICK_HEAD",
        "A cherry-pick",
        "git cherry-pick --abort",
    ),
    ("REVERT_HEAD", "A revert", "git revert --abort"),
];

// [impl->req~git-560~1]
/// Why a merge, pull, or undo must not start now: a lock, an operation in progress, or a detached HEAD.
fn merge_preflight(root: &Path) -> Option<String> {
    let mut args = vec!["rev-parse", "--git-path", "index.lock"];
    for (name, _, _) in IN_PROGRESS {
        args.extend(["--git-path", name]);
    }
    let paths = git(root, &args);
    if !paths.ok {
        return Some(error_text(&paths));
    }
    let mut found = paths.stdout.lines().map(|p| root.join(p));
    if let Some(lock) = found.next().filter(|p| p.exists()) {
        return Some(format!(
            "Another git program is working in this repository now (the file {} exists). \
             Wait until it stops and try again. If no git program runs, delete that file and try again.",
            lock.display()
        ));
    }
    for ((_, what, abort), path) in IN_PROGRESS.iter().zip(found) {
        if path.exists() {
            return Some(format!(
                "{what} is in progress in this repository. Finish it, or stop it with `{abort}`, then try again."
            ));
        }
    }
    if detached_refusal(root).is_some() {
        return Some(
            "HEAD is not on a branch (detached HEAD), so a merge would belong to no branch. \
             Check out a branch first and try again."
                .into(),
        );
    }
    None
}

fn newest_stamp(root: &Path, prefix: &str) -> Option<String> {
    let r = git(
        root,
        &[
            "for-each-ref",
            "--sort=-refname",
            "--count=1",
            "--format=%(refname:lstrip=3)",
            prefix,
        ],
    );
    r.ok.then(|| non_empty(r.out())).flatten()
}

// [impl->req~git-540~1]
/// Saves HEAD as `refs/sailor/backup/<millis>` and prunes all but the newest backups.
fn save_backup(root: &Path) -> Result<String, String> {
    let millis = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(err)?
        .as_millis();
    let stamp = format!("{millis:013}");
    let saved = git_owned(
        root,
        &[
            "update-ref".into(),
            format!("{BACKUP_REFS}{stamp}"),
            "HEAD".into(),
        ],
    );
    if !saved.ok {
        return Err(format!(
            "SaiLoR could not save a backup of HEAD, so it did not merge. {}",
            error_text(&saved)
        ));
    }
    let all = git(
        root,
        &[
            "for-each-ref",
            "--sort=-refname",
            "--format=%(refname:lstrip=3)",
            BACKUP_REFS,
        ],
    );
    for old in all.stdout.lines().skip(BACKUPS_KEPT) {
        drop_backup(root, old);
    }
    Ok(stamp)
}

fn drop_backup(root: &Path, stamp: &str) {
    for prefix in [BACKUP_REFS, RESULT_REFS] {
        git_owned(
            root,
            &["update-ref".into(), "-d".into(), format!("{prefix}{stamp}")],
        );
    }
}

// [impl->req~git-540~1]
fn record_result(root: &Path, stamp: &str) {
    git_owned(
        root,
        &[
            "update-ref".into(),
            format!("{RESULT_REFS}{stamp}"),
            "HEAD".into(),
        ],
    );
}

// [impl->req~git-230~1]
/// `beginMergeInto`: up to the point where the reviewer has to decide.
fn begin_merge_into(root: &Path, rel_path: &str, r: &str) -> Result<Value, String> {
    if git(root, &["merge-base", "--is-ancestor", r, "HEAD"]).ok {
        return Ok(json!({ "kind": "up-to-date" }));
    }
    let stamp = match save_backup(root) {
        Ok(stamp) => stamp,
        Err(message) => return Ok(error(message)),
    };
    let started = begin_merge_after_backup(root, rel_path, r);
    match started.as_ref().ok().and_then(|v| v["kind"].as_str()) {
        Some("fast-forwarded") => record_result(root, &stamp),
        Some("merge") => {}
        _ => drop_backup(root, &stamp),
    }
    started
}

fn begin_merge_after_backup(root: &Path, rel_path: &str, r: &str) -> Result<Value, String> {
    if git(root, &["merge-base", "--is-ancestor", "HEAD", r]).ok {
        let ff = git(root, &["merge", "--ff-only", r]);
        return Ok(if ff.ok {
            json!({ "kind": "fast-forwarded" })
        } else {
            error(error_text(&ff))
        });
    }
    let base_run = git(root, &["merge-base", "HEAD", r]);
    let base = match base_run
        .ok
        .then(|| base_run.out())
        .filter(|s| !s.is_empty())
    {
        Some(sha) => read_at(root, rel_path, sha)?,
        None => None,
    };
    let ours = read_at(root, rel_path, "HEAD")?;
    let theirs = read_at(root, rel_path, r)?;
    let (ours, theirs) = match (ours, theirs) {
        (Some(ours), Some(theirs)) => (ours, theirs),
        (None, _) => {
            return Ok(error(
                "The project file does not exist at HEAD. Merge this by hand with git.",
            ));
        }
        (Some(_), None) => {
            return Ok(error(format!(
                "The project file does not exist at {r}. Merge this by hand with git."
            )));
        }
    };
    let merge = git(root, &["merge", "--no-commit", "--no-ff", r]);
    if !git(root, &["rev-parse", "--verify", "-q", "MERGE_HEAD"]).ok {
        return Ok(error(error_text(&merge)));
    }
    let dir = project_rel_dir(root, rel_path);
    let prefix = format!("{dir}/");
    let parsed = |t: &str| serde_json::from_str(t).unwrap_or(Value::Null);
    let (mine, other) = (
        own_matcher(&parsed(&ours.text)),
        own_matcher(&parsed(&theirs.text)),
    );
    let others: Vec<String> = parse_porcelain(&status_changes(root, false).stdout)
        .into_iter()
        .filter(|c| c.unmerged)
        .map(|c| c.path)
        .filter(|p| {
            p != rel_path
                && !p
                    .strip_prefix(&prefix)
                    .is_some_and(|rest| mine(rest) || other(rest))
        })
        .collect();
    if !others.is_empty() {
        git(root, &["merge", "--abort"]);
        return Ok(json!({ "kind": "conflict-elsewhere", "paths": others }));
    }
    Ok(json!({ "kind": "merge", "ref": r, "base": base, "ours": ours, "theirs": theirs }))
}

// [impl->req~git-330~1]
fn is_remote_tracking_ref(root: &Path, r: &str) -> bool {
    let run = git(
        root,
        &["rev-parse", "--symbolic-full-name", "--verify", "-q", r],
    );
    run.ok && run.out().starts_with("refs/remotes/")
}

// [impl->req~git-560~1]
/// Checks shared by `pull_begin` and `merge_preview`; `Ok` is the upstream to merge.
fn pull_target(root: &Path, rel_path: &str) -> Result<String, Value> {
    if let Some(message) = merge_preflight(root) {
        return Err(error(message));
    }
    let dirty = merge_blocking_dirty(root, rel_path);
    if !dirty.is_empty() {
        return Err(json!({ "kind": "dirty", "paths": dirty }));
    }
    let up = git(
        root,
        &["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"],
    );
    if !up.ok {
        let b = git(root, &["symbolic-ref", "--short", "-q", "HEAD"]);
        let branch = if b.ok { non_empty(b.out()) } else { None };
        return Err(json!({ "kind": "no-upstream", "branch": branch }));
    }
    let fetch = run_git(&["fetch"], Some(root), NETWORK_TIMEOUT, &[]);
    if !fetch.ok {
        return Err(error(error_text(&fetch)));
    }
    Ok(up.out().to_string())
}

// [impl->req~git-560~1]
/// Checks shared by `merge_begin` and `merge_preview`, after `assert_ref`.
fn merge_target(root: &Path, rel_path: &str, r: &str) -> Result<(), Value> {
    if let Some(message) = merge_preflight(root) {
        return Err(error(message));
    }
    let dirty = merge_blocking_dirty(root, rel_path);
    if !dirty.is_empty() {
        return Err(json!({ "kind": "dirty", "paths": dirty }));
    }
    if r.starts_with("refs/remotes/") || is_remote_tracking_ref(root, r) {
        let fetch = run_git(&["fetch"], Some(root), NETWORK_TIMEOUT, &[]);
        if !fetch.ok {
            return Err(error(error_text(&fetch)));
        }
    }
    let commit = format!("{r}^{{commit}}");
    if !git(root, &["rev-parse", "--verify", "-q", &commit]).ok {
        return Err(error(format!("There is no branch named {r}.")));
    }
    Ok(())
}

fn changed_between(root: &Path, from: &str, to: &str) -> Vec<String> {
    let r = git(
        root,
        &["diff", "--name-only", "-z", "--no-renames", from, to, "--"],
    );
    r.stdout
        .split('\0')
        .filter(|p| !p.is_empty())
        .map(String::from)
        .collect()
}

// [impl->req~git-550~1]
/// Paths that `git merge r` would leave conflicted, or the paths both sides changed if git is too old.
fn expected_conflicts(root: &Path, base: &str, r: &str) -> Vec<String> {
    let tree = git(
        root,
        &[
            "merge-tree",
            "--write-tree",
            "--name-only",
            "--no-messages",
            "-z",
            "HEAD",
            r,
        ],
    );
    if tree.ok {
        return vec![];
    }
    if tree.code == Some(1) {
        let mut paths: Vec<String> = vec![];
        for p in tree.stdout.split('\0').skip(1).filter(|p| !p.is_empty()) {
            if !paths.iter().any(|q| q == p) {
                paths.push(p.to_string());
            }
        }
        return paths;
    }
    let ours = changed_between(root, base, "HEAD");
    changed_between(root, base, r)
        .into_iter()
        .filter(|p| ours.contains(p))
        .collect()
}

/// `mergePreview`: what `begin_merge_into(r)` would change, without touching the working tree.
fn merge_preview_of(root: &Path, rel_path: &str, r: &str) -> Value {
    if git(root, &["merge-base", "--is-ancestor", r, "HEAD"]).ok {
        return json!({ "kind": "up-to-date" });
    }
    let base_run = git(root, &["merge-base", "HEAD", r]);
    let Some(base) = base_run.ok.then(|| non_empty(base_run.out())).flatten() else {
        return error(format!(
            "HEAD and {r} share no history, so git cannot merge them."
        ));
    };
    let fast_forward = base == git(root, &["rev-parse", "HEAD"]).out();
    let meta = |rev: &str| {
        let shown = git_owned(root, &["show".into(), format!("{rev}:{rel_path}")]);
        serde_json::from_str(&shown.stdout).unwrap_or(Value::Null)
    };
    let (mine, other) = (own_matcher(&meta("HEAD")), own_matcher(&meta(r)));
    let prefix = format!("{}/", project_rel_dir(root, rel_path));
    let own_rest = |p: &str| {
        p.strip_prefix(&prefix)
            .filter(|rest| mine(rest) || other(rest))
            .map(String::from)
    };
    let in_project = |p: &String| p == rel_path || own_rest(p).is_some();
    let files: Vec<String> = changed_between(root, &base, r)
        .into_iter()
        .filter(in_project)
        .collect();
    let mut papers: Vec<String> = vec![];
    for rest in files.iter().filter_map(|p| own_rest(p)) {
        let id = rest.split('/').next().unwrap_or_default().to_string();
        if !papers.contains(&id) {
            papers.push(id);
        }
    }
    let (conflicts, elsewhere): (Vec<String>, Vec<String>) = if fast_forward {
        (vec![], vec![])
    } else {
        expected_conflicts(root, &base, r)
            .into_iter()
            .partition(in_project)
    };
    json!({
        "kind": "preview",
        "ref": r,
        "fastForward": fast_forward,
        "files": files,
        "papers": papers,
        "conflicts": conflicts,
        "conflictsElsewhere": elsewhere,
    })
}

// [impl->req~git-220~1]
pub(super) fn pull_begin(
    session: &Mutex<Session>,
    root: &str,
    rel_path: &str,
) -> Result<Value, String> {
    let root = assert_root(session, root)?;
    assert_rel_path(rel_path)?;
    match pull_target(&root, rel_path) {
        Ok(up) => begin_merge_into(&root, rel_path, &up),
        Err(refused) => Ok(refused),
    }
}

// [impl->req~git-80~1]
// [impl->req~git-330~1]
pub(super) fn merge_begin(
    session: &Mutex<Session>,
    root: &str,
    rel_path: &str,
    r: &str,
) -> Result<Value, String> {
    let root = assert_root(session, root)?;
    assert_rel_path(rel_path)?;
    assert_ref(r)?;
    match merge_target(&root, rel_path, r) {
        Ok(()) => begin_merge_into(&root, rel_path, r),
        Err(refused) => Ok(refused),
    }
}

// [impl->req~git-550~1]
/// The dry run before `pull_begin` (no `r`) or `merge_begin`: same refusals, no merge.
pub(super) fn merge_preview(
    session: &Mutex<Session>,
    root: &str,
    rel_path: &str,
    r: Option<&str>,
) -> Result<Value, String> {
    let root = assert_root(session, root)?;
    assert_rel_path(rel_path)?;
    let target = match r {
        Some(r) => {
            assert_ref(r)?;
            merge_target(&root, rel_path, r).map(|()| r.to_string())
        }
        None => pull_target(&root, rel_path),
    };
    Ok(match target {
        Ok(r) => merge_preview_of(&root, rel_path, &r),
        Err(refused) => refused,
    })
}

// [impl->req~git-540~1]
/// Moves the branch back to the backup taken before the last merge or pull SaiLoR completed.
pub(super) fn undo_merge(
    session: &Mutex<Session>,
    root: &str,
    rel_path: &str,
) -> Result<GitRun, String> {
    let root = assert_root(session, root)?;
    assert_rel_path(rel_path)?;
    if let Some(message) = merge_preflight(&root) {
        return Ok(GitRun::failed(message));
    }
    let Some(stamp) = newest_stamp(&root, RESULT_REFS) else {
        return Ok(GitRun::failed(
            "There is no merge or pull to undo. SaiLoR can only undo a merge or pull that it made.",
        ));
    };
    let sha = |r: String| {
        let run = git_owned(
            &root,
            &["rev-parse".into(), "--verify".into(), "-q".into(), r],
        );
        run.ok.then(|| run.out().to_string())
    };
    let backup = format!("{BACKUP_REFS}{stamp}");
    let (Some(result), Some(_)) = (sha(format!("{RESULT_REFS}{stamp}")), sha(backup.clone()))
    else {
        return Ok(GitRun::failed(
            "The backup of the last merge is missing, so SaiLoR cannot undo it.",
        ));
    };
    if sha("HEAD".into()).as_deref() != Some(result.as_str()) {
        return Ok(GitRun::failed(
            "The branch changed after the last merge or pull (for example, a new commit or a branch switch). \
             Undo would remove that work, so SaiLoR does not undo the merge.",
        ));
    }
    let dirty = merge_blocking_dirty(&root, rel_path);
    if !dirty.is_empty() {
        return Ok(GitRun::failed(format!(
            "Undo needs a clean working tree. Commit, stash, or discard these changes first: {}.",
            dirty.join(", ")
        )));
    }
    let reset = git_owned(&root, &["reset".into(), "--keep".into(), backup]);
    if reset.ok {
        drop_backup(&root, &stamp);
    }
    Ok(reset)
}

// [impl->req~git-570~1]
pub(super) fn pull_finish(
    session: &Mutex<Session>,
    root: &str,
    rel_path: &str,
    working: &Contents,
) -> Result<GitRun, String> {
    let root = assert_root(session, root)?;
    Ok(as_run(|| {
        assert_rel_path(rel_path)?;
        write_contents(session, &root, &root.join(rel_path), working)?;
        let mut paths = vec![rel_path.to_string()];
        paths.extend(own_changed_paths(&root, rel_path, &working.meta_text)?);
        for p in &paths {
            let file = root.join(p);
            if file.exists()
                && serde_json::from_str::<Value>(&read_lossy(&file).map_err(err)?).is_err()
            {
                return Ok(GitRun::failed(format!(
                    "{p} is not valid JSON after the merge, so SaiLoR did not commit it. Abort the merge and try again."
                )));
            }
        }
        let mut add: Vec<String> = vec!["add".into(), "--".into()];
        add.extend(paths);
        let added = git_owned(&root, &add);
        if !added.ok {
            return Ok(added);
        }
        let committed = git(&root, &["commit", "--no-edit"]);
        if let Some(stamp) = committed
            .ok
            .then(|| newest_stamp(&root, BACKUP_REFS))
            .flatten()
        {
            record_result(&root, &stamp);
        }
        Ok(committed)
    }))
}

pub(super) fn pull_abort(session: &Mutex<Session>, root: &str) -> Result<GitRun, String> {
    let root = assert_root(session, root)?;
    Ok(git(&root, &["merge", "--abort"]))
}
