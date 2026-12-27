//! Branch listing, creation, deletion, checkout, and carry-over branch switching.

use super::parse::{
    own_matcher, parse_porcelain, project_rel_dir, Change, BRANCH_SWITCH_STASH_MESSAGE,
};
use super::runner::{as_run, error, error_text, git, status_changes, GitRun};
use super::snapshot::{read_at, write_contents, Contents};
use super::stash::{drop_carry_over, pop_carry_over};
use super::validate::{assert_ref, assert_rel_path, assert_root};
use crate::authz::Session;
use crate::project::{self, FEEDBACK_DIR};
use serde_json::{json, Value};
use std::sync::Mutex;

const CARRY_OVER_STRANDED: &str = "Your uncommitted changes were not lost — they are kept as a stash. Open Git and use \"Stashed changes\" to restore them.";

pub(super) fn branches(session: &Mutex<Session>, root: &str) -> Result<Vec<Value>, String> {
    let root = assert_root(session, root)?;
    let r = git(
        &root,
        &[
            "for-each-ref",
            "--format=%(refname)%09%(refname:short)%09%(HEAD)",
            "refs/heads",
            "refs/remotes",
        ],
    );
    if !r.ok {
        return Ok(vec![]);
    }
    Ok(r.stdout
        .split('\n')
        .filter(|l| !l.is_empty())
        .map(|l| {
            let mut f = l.split('\t');
            (
                f.next().unwrap_or(""),
                f.next().unwrap_or(""),
                f.next().unwrap_or(""),
            )
        })
        .filter(|(refname, _, _)| !refname.ends_with("/HEAD"))
        .map(|(refname, name, head)| {
            json!({
                "name": name,
                "current": head == "*",
                "remote": refname.starts_with("refs/remotes/"),
            })
        })
        .collect())
}

// [impl->req~git-340~1]
pub(super) fn branch_create(
    session: &Mutex<Session>,
    root: &str,
    name: &str,
) -> Result<GitRun, String> {
    let root = assert_root(session, root)?;
    assert_ref(name)?;
    Ok(git(&root, &["branch", "--", name]))
}

// [impl->req~git-360~1]
pub(super) fn branch_delete(
    session: &Mutex<Session>,
    root: &str,
    branch: &str,
) -> Result<GitRun, String> {
    let root = assert_root(session, root)?;
    assert_ref(branch)?;
    Ok(git(&root, &["branch", "-d", "--", branch]))
}

pub(super) fn checkout(
    session: &Mutex<Session>,
    root: &str,
    branch: &str,
) -> Result<GitRun, String> {
    let root = assert_root(session, root)?;
    assert_ref(branch)?;
    Ok(git(&root, &["checkout", branch, "--"]))
}

// [impl->req~dat-390~1]
// [impl->req~git-340~1]
// [impl->req~git-350~1]
pub(super) fn branch_switch_begin(
    session: &Mutex<Session>,
    root: &str,
    rel_path: &str,
    branch: &str,
) -> Result<Value, String> {
    let root = assert_root(session, root)?;
    assert_rel_path(rel_path)?;
    assert_ref(branch)?;
    let dir = project_rel_dir(&root, rel_path);
    let ours = project::read_project(session, &root.join(rel_path));
    let raw = ours
        .as_ref()
        .ok()
        .and_then(|o| serde_json::from_str(&o.text).ok())
        .unwrap_or(Value::Null);
    let matches = own_matcher(&raw);
    let prefix = format!("{dir}/");
    let in_scope = |p: &str| p == rel_path || p.strip_prefix(&prefix).is_some_and(&matches);

    let feedback_prefix = format!("{dir}/{FEEDBACK_DIR}/");
    let changes: Vec<Change> = parse_porcelain(&status_changes(&root, true).stdout)
        .into_iter()
        .filter(|c| !c.path.starts_with(&feedback_prefix))
        .collect();
    let others: Vec<&str> = changes
        .iter()
        .map(|c| c.path.as_str())
        .filter(|p| !in_scope(p))
        .collect();
    if !others.is_empty() {
        return Ok(json!({ "kind": "other-files-dirty", "paths": others }));
    }
    if !changes.iter().any(|c| in_scope(&c.path)) {
        return Ok(json!({ "kind": "no-changes" }));
    }

    let source = git(&root, &["symbolic-ref", "--short", "-q", "HEAD"]);
    let source_branch = if source.ok { source.out() } else { "" };
    if source_branch.is_empty() {
        return Ok(error("Cannot switch branches from a detached HEAD."));
    }
    let old_head = git(&root, &["rev-parse", "HEAD"]);
    let base = read_at(&root, rel_path, old_head.out())?;
    let ours = match ours {
        Ok(o) => o,
        Err(e) => {
            return Ok(error(format!(
                "Could not read the project's current state: {e}"
            )))
        }
    };
    let Some(theirs) = read_at(&root, rel_path, branch)? else {
        return Ok(error(format!(
            "The project file does not exist on branch \"{branch}\"."
        )));
    };

    let exclude = format!(":(exclude){feedback_prefix}");
    let stash = git(
        &root,
        &[
            "stash",
            "push",
            "-u",
            "-m",
            BRANCH_SWITCH_STASH_MESSAGE,
            "--",
            rel_path,
            &dir,
            &exclude,
        ],
    );
    if !stash.ok {
        return Ok(error(error_text(&stash)));
    }
    let co = git(&root, &["checkout", branch, "--"]);
    if !co.ok {
        let restored = pop_carry_over(&root).ok;
        return Ok(error(if restored {
            error_text(&co)
        } else {
            format!("{}\n\n{CARRY_OVER_STRANDED}", error_text(&co))
        }));
    }
    Ok(json!({
        "kind": "merge",
        "sourceBranch": source_branch,
        "base": base,
        "ours": ours,
        "theirs": theirs,
    }))
}

pub(super) fn branch_switch_finish(
    session: &Mutex<Session>,
    root: &str,
    rel_path: &str,
    resolved: &Contents,
) -> Result<GitRun, String> {
    let root = assert_root(session, root)?;
    Ok(as_run(|| {
        assert_rel_path(rel_path)?;
        write_contents(session, &root, &root.join(rel_path), resolved)?;
        Ok(drop_carry_over(&root))
    }))
}

pub(super) fn branch_switch_abort(
    session: &Mutex<Session>,
    root: &str,
    source_branch: &str,
) -> Result<GitRun, String> {
    let root = assert_root(session, root)?;
    assert_ref(source_branch)?;
    let co = git(&root, &["checkout", source_branch, "--"]);
    if !co.ok {
        return Ok(co);
    }
    let pop = pop_carry_over(&root);
    if pop.ok {
        return Ok(pop);
    }
    Ok(GitRun {
        stderr: format!("{}\n\n{CARRY_OVER_STRANDED}", error_text(&pop)),
        ..pop
    })
}
