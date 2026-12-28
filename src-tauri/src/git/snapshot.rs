//! Reading/writing project snapshots at revisions, basic repo queries, commits, logs, and discard.

use super::parse::{
    annotations_rel_dir, own_changed_paths, own_matcher, parse_annotation_authors, parse_git_log,
    parse_porcelain, project_rel_dir,
};
use super::runner::{
    as_run, detached_refusal, error, error_text, git, git_owned, non_empty, run_git,
    status_changes, GitRun, NETWORK_TIMEOUT, TIMEOUT,
};
use super::validate::{
    assert_inside_root, assert_rel_path, assert_root, ref_problem, validate_clone_path,
    validate_git_url,
};
use crate::authz::{err, lock, Session};
use crate::paths::{dir_of, normalize};
use crate::project::{self, read_meta, FileText, Opened, SaveFile};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::fs;
use std::io;
use std::path::Path;
use std::sync::Mutex;
use std::thread;

// [impl->req~git-370~1]
const LOG_MAX_COMMITS: usize = 250;

/// A project at a git revision: the stored `project.json` text and, for a split
/// project, its own parseable annotation files (`<paperId>/<name>.json`,
/// annotations-relative). The TS side assembles it, as for `project_open`.
#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct Snapshot {
    pub text: String,
    pub files: Vec<FileText>,
}

// [impl->req~git-380~1]
fn show_all(root: &Path, rev: &str, paths: &[String]) -> Vec<GitRun> {
    let chunk = paths.len().div_ceil(8).max(1);
    thread::scope(|s| {
        let workers: Vec<_> = paths
            .chunks(chunk)
            .map(|c| {
                s.spawn(move || {
                    c.iter()
                        .map(|p| git(root, &["show", &format!("{rev}:{p}")]))
                        .collect::<Vec<_>>()
                })
            })
            .collect();
        workers
            .into_iter()
            .flat_map(|w| w.join().unwrap_or_else(|e| std::panic::resume_unwind(e)))
            .collect()
    })
}

/// `readProjectAtRevision`: `None` when `rel_path` does not exist at `rev`;
/// `Err` when it exists but is not JSON.
pub(super) fn read_at(root: &Path, rel_path: &str, rev: &str) -> Result<Option<Snapshot>, String> {
    let show = git(root, &["show", &format!("{rev}:{rel_path}")]);
    if !show.ok {
        return Ok(None);
    }
    let raw: Value = serde_json::from_str(&show.stdout).map_err(err)?;
    if project::is_legacy_shape(&raw) {
        return Ok(Some(Snapshot {
            text: show.stdout,
            files: vec![],
        }));
    }
    let dir = annotations_rel_dir(rel_path, &raw);
    let prefix = format!("{dir}/");
    let ls = git(
        root,
        &["ls-tree", "-r", "--name-only", "-z", rev, "--", &dir],
    );
    let own = own_matcher(&raw);
    let matched: Vec<String> = if ls.ok {
        ls.stdout
            .split('\0')
            .filter(|p| p.strip_prefix(&prefix).is_some_and(&own))
            .map(str::to_string)
            .collect()
    } else {
        vec![]
    };
    let files = matched
        .iter()
        .zip(show_all(root, rev, &matched))
        .filter(|(_, r)| r.ok && serde_json::from_str::<Value>(&r.stdout).is_ok())
        .map(|(p, r)| FileText {
            rel_path: p[prefix.len()..].to_string(),
            text: r.stdout,
        })
        .collect();
    Ok(Some(Snapshot {
        text: show.stdout,
        files,
    }))
}

/// `{ metaText, files }` from `splitProjectFiles`.
#[derive(Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Contents {
    pub meta_text: String,
    pub files: Vec<SaveFile>,
}

pub(super) fn write_contents(
    session: &Mutex<Session>,
    root: &Path,
    file: &Path,
    c: &Contents,
) -> Result<(), String> {
    assert_inside_root(root, file)?;
    project::write_project_files(session, file, Some(&c.meta_text), &c.files)
}

// [impl->req~git-10~1]
pub(super) fn probe() -> Value {
    let r = run_git(&["--version"], None, TIMEOUT, &[]);
    if r.ok {
        return json!({ "available": true, "version": r.out(), "error": "" });
    }
    let e = r.stderr.trim();
    let e = if e.is_empty() {
        "git was not found on this system's PATH."
    } else {
        e
    };
    json!({ "available": false, "version": "", "error": e })
}

// [impl->req~git-100~1]
pub(super) fn clone(session: &Mutex<Session>, url: &str, dest: &str) -> Value {
    if let Some(e) = validate_git_url(url).or_else(|| validate_clone_path(dest)) {
        return json!({ "ok": false, "error": e });
    }
    let r = run_git(&["clone", "--", url, dest], None, NETWORK_TIMEOUT, &[]);
    if !r.ok {
        return json!({ "ok": false, "error": error_text(&r) });
    }
    lock(session)
        .known_git_roots
        .insert(normalize(Path::new(dest)));
    json!({ "ok": true, "dest": dest })
}

// [impl->req~git-110~1]
pub(super) fn info(session: &Mutex<Session>, project_path: &str) -> Option<Value> {
    let file = Path::new(project_path);
    let dir = dir_of(file);
    let run = |args: &[&str]| git(dir, args);
    let inside = run(&["rev-parse", "--is-inside-work-tree"]);
    if !inside.ok || inside.out() != "true" {
        return None;
    }
    let top = run(&["rev-parse", "--show-toplevel"]);
    let prefix = run(&["rev-parse", "--show-prefix"]);
    let head = run(&["rev-parse", "--verify", "-q", "HEAD"]);
    let branch = run(&["symbolic-ref", "--short", "-q", "HEAD"]);
    let upstream = run(&["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]);
    let behind = run(&["rev-list", "--count", "HEAD..@{u}"]);

    let root = top.out().to_string();
    let base_name = file.file_name().unwrap_or_default().to_string_lossy();
    let rel_path = format!("{}{base_name}", prefix.out());
    let branch = if branch.ok {
        non_empty(branch.out())
    } else {
        None
    };
    let upstream = if upstream.ok {
        non_empty(upstream.out())
    } else {
        None
    };
    let behind = match (&upstream, behind.ok) {
        (Some(_), true) if behind.out().is_empty() => Some(0),
        (Some(_), true) => behind.out().parse::<u64>().ok(),
        _ => None,
    };
    if !root.is_empty() {
        lock(session)
            .known_git_roots
            .insert(normalize(Path::new(&root)));
    }
    let annotations_dir = annotations_rel_dir(&rel_path, &read_meta(file));
    Some(json!({
        "root": root,
        "relPath": rel_path,
        "branch": branch,
        "upstream": upstream,
        "hasHead": head.ok,
        "behind": behind,
        "annotationsDir": annotations_dir,
    }))
}

// [impl->req~git-120~1]
pub(super) fn status(session: &Mutex<Session>, root: &str) -> Result<Value, String> {
    let root = assert_root(session, root)?;
    let st = status_changes(&root, false);
    let diff = if git(&root, &["rev-parse", "--verify", "-q", "HEAD"]).ok {
        git(
            &root,
            &[
                "--no-pager",
                "diff",
                "--no-ext-diff",
                "--no-textconv",
                "--no-color",
                "HEAD",
                "--",
            ],
        )
        .stdout
    } else {
        String::new()
    };
    Ok(json!({ "porcelain": st.stdout, "diff": diff }))
}

pub(super) fn head_content(
    session: &Mutex<Session>,
    root: &str,
    rel_path: &str,
) -> Result<Option<Snapshot>, String> {
    let root = assert_root(session, root)?;
    assert_rel_path(rel_path)?;
    read_at(&root, rel_path, "HEAD")
}

pub(super) fn working_content(
    session: &Mutex<Session>,
    root: &str,
    rel_path: &str,
) -> Result<Option<Opened>, String> {
    let root = assert_root(session, root)?;
    assert_rel_path(rel_path)?;
    Ok(project::read_project(session, &root.join(rel_path)).ok())
}

// [impl->req~git-370~1]
pub(super) fn log_begin(
    session: &Mutex<Session>,
    root: &str,
    rel_path: &str,
) -> Result<Value, String> {
    let root = assert_root(session, root)?;
    assert_rel_path(rel_path)?;
    let dir = project_rel_dir(&root, rel_path);
    let max = format!("--max-count={LOG_MAX_COMMITS}");
    let r = git(
        &root,
        &[
            "log",
            &max,
            "--date=iso-strict",
            "--format=%x00%H%x09%aI%x09%s",
            "--",
            rel_path,
            &dir,
        ],
    );
    if !r.ok {
        return Ok(json!({ "commits": [], "truncated": false, "error": error_text(&r) }));
    }
    let commits = parse_git_log(&r.stdout);
    let truncated = commits.len() == LOG_MAX_COMMITS;
    Ok(json!({ "commits": commits, "truncated": truncated, "error": null }))
}

// [impl->req~git-370~1]
pub(super) fn log_diff(
    session: &Mutex<Session>,
    root: &str,
    rel_path: &str,
    rev: &str,
) -> Result<Value, String> {
    let root = assert_root(session, root)?;
    assert_rel_path(rel_path)?;
    if ref_problem(rev).is_some() {
        return Ok(error("Not a valid revision."));
    }
    let (Ok(head), Ok(parent)) = (
        read_at(&root, rel_path, rev),
        read_at(&root, rel_path, &format!("{rev}^")),
    ) else {
        return Ok(error(
            "The project file could not be read at this revision.",
        ));
    };
    Ok(match (head, parent) {
        (None, _) => error("Could not read this revision."),
        (Some(_), None) => json!({ "kind": "initial" }),
        (Some(head), Some(parent)) => json!({ "kind": "texts", "head": head, "parent": parent }),
    })
}

pub(super) fn commit(
    session: &Mutex<Session>,
    root: &str,
    paths: &[String],
    message: &str,
    amend: bool,
) -> Result<GitRun, String> {
    let root = assert_root(session, root)?;
    for p in paths {
        assert_rel_path(p)?;
    }
    if paths.is_empty() {
        return Ok(GitRun::failed("Nothing selected to commit."));
    }
    if let Some(d) = detached_refusal(&root) {
        return Ok(d);
    }
    Ok(add_and_commit(&root, paths, message, amend))
}

// [impl->req~git-170~1]
// [impl->req~git-180~1]
fn add_and_commit(root: &Path, paths: &[String], message: &str, amend: bool) -> GitRun {
    let mut add: Vec<String> = vec!["add".into(), "--".into()];
    add.extend(paths.iter().cloned());
    let added = git_owned(root, &add);
    if !added.ok {
        return added;
    }
    let mut args: Vec<String> = vec!["commit".into(), "-m".into(), message.into()];
    if amend {
        args.push("--amend".into());
    }
    args.push("--".into());
    args.extend(paths.iter().cloned());
    git_owned(root, &args)
}

// [impl->req~git-180~1]
pub(super) fn last_commit_message(
    session: &Mutex<Session>,
    root: &str,
) -> Result<Option<String>, String> {
    let root = assert_root(session, root)?;
    let r = git(&root, &["log", "-1", "--format=%B"]);
    Ok(r.ok.then(|| r.stdout.strip_suffix('\n').unwrap_or(&r.stdout).to_string()))
}

// [impl->req~git-320~1]
pub(super) fn push(session: &Mutex<Session>, root: &str) -> Result<GitRun, String> {
    let root = assert_root(session, root)?;
    Ok(run_git(&["push"], Some(&root), NETWORK_TIMEOUT, &[]))
}

// [impl->req~git-510~1]
pub(super) fn annotation_authors(
    session: &Mutex<Session>,
    root: &str,
    rel_path: &str,
) -> Result<Value, String> {
    let root = assert_root(session, root)?;
    assert_rel_path(rel_path)?;
    let dir = project_rel_dir(&root, rel_path);
    let name = git(&root, &["config", "--get", "user.name"]);
    let email = git(&root, &["config", "--get", "user.email"]);
    let log = git(
        &root,
        &[
            "-c",
            "core.quotePath=false",
            "log",
            "--no-merges",
            "--format=%x00%an%x09%ae",
            "--name-only",
            "--",
            &dir,
        ],
    );
    let name = if name.ok { name.out() } else { "" };
    let email = if email.ok { email.out() } else { "" };
    let me =
        (!name.is_empty() || !email.is_empty()).then(|| json!({ "name": name, "email": email }));
    let files = if log.ok {
        parse_annotation_authors(&log.stdout, &dir)
    } else {
        Map::new()
    };
    Ok(json!({ "me": me, "files": files }))
}

// [impl->req~git-150~1]
/// `git:commitPartial`: write `committed`, stage and commit it, then always
/// write `working` back.
#[allow(clippy::too_many_arguments)]
pub(super) fn commit_partial(
    session: &Mutex<Session>,
    root: &str,
    rel_path: &str,
    committed: &Contents,
    working: &Contents,
    other_paths: &[String],
    message: &str,
    amend: bool,
) -> Result<GitRun, String> {
    let root = assert_root(session, root)?;
    assert_rel_path(rel_path)?;
    for p in other_paths {
        assert_rel_path(p)?;
    }
    if let Some(d) = detached_refusal(&root) {
        return Ok(d);
    }
    let full = root.join(rel_path);
    let attempt = (|| -> Result<GitRun, String> {
        write_contents(session, &root, &full, committed)?;
        let mut paths = vec![rel_path.to_string()];
        paths.extend(own_changed_paths(&root, rel_path, &committed.meta_text)?);
        paths.extend(other_paths.iter().cloned());
        Ok(add_and_commit(&root, &paths, message, amend))
    })();
    let restored = write_contents(session, &root, &full, working);
    Ok(match restored {
        Err(e) => GitRun::failed(e),
        Ok(()) => attempt.unwrap_or_else(GitRun::failed),
    })
}

pub(super) fn write_working(
    session: &Mutex<Session>,
    root: &str,
    rel_path: &str,
    working: &Contents,
) -> Result<GitRun, String> {
    let root = assert_root(session, root)?;
    assert_rel_path(rel_path)?;
    Ok(as_run(|| {
        write_contents(session, &root, &root.join(rel_path), working)?;
        Ok(GitRun::done())
    }))
}

// [impl->req~git-190~1]
pub(super) fn discard_file(
    session: &Mutex<Session>,
    root: &str,
    rel_path: &str,
    project_rel_path: &str,
) -> Result<GitRun, String> {
    let root = assert_root(session, root)?;
    Ok(as_run(|| {
        assert_rel_path(rel_path)?;
        assert_rel_path(project_rel_path)?;
        let own_dir = project_rel_dir(&root, project_rel_path);
        if rel_path == project_rel_path
            || rel_path == own_dir
            || rel_path.starts_with(&format!("{own_dir}/"))
        {
            return Ok(GitRun::failed(
                "Discarding the project's own file here is not supported — use the field review above.",
            ));
        }
        let st = git(&root, &["status", "--porcelain=v1", "-z", "--", rel_path]);
        let Some(change) = parse_porcelain(&st.stdout).into_iter().next() else {
            return Ok(GitRun::done());
        };
        if change.unmerged || change.from.is_some() {
            return Ok(GitRun::failed(
                "Discarding a merge conflict or a rename is not supported here — use git directly.",
            ));
        }
        if !change.code.starts_with('?') {
            return Ok(git(&root, &["checkout", "--", rel_path]));
        }
        let full = root.join(rel_path.trim_end_matches('/'));
        assert_inside_root(&root, &full)?;
        if rel_path.ends_with('/') {
            match fs::remove_dir_all(&full) {
                Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(err(e)),
                _ => {}
            }
        } else {
            fs::remove_file(&full).map_err(err)?;
        }
        Ok(GitRun::done())
    }))
}
