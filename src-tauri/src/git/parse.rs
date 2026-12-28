//! Parsers for git output (porcelain status, log, stash, authors) and path scoping rules.

use super::runner::{error_text, status_changes};
use crate::authz::err;
use crate::paths::{js_trim, truthy};
use crate::project::{
    annotations_dir_of, annotations_dir_ok, read_meta, DEFAULT_ANNOTATIONS_DIR, FEEDBACK_DIR,
};
use serde::Serialize;
use serde_json::{json, Map, Value};
use std::collections::HashSet;
use std::path::Path;

pub(super) const BRANCH_SWITCH_STASH_MESSAGE: &str = "sailor: switching branch";
pub(super) const MANUAL_STASH_PREFIX: &str = "sailor stash: ";
pub(super) const STASH_LIST_FORMAT: &str = "%gd%x09%H%x09%cI%x09%gs%x00";

#[derive(Debug, Clone, PartialEq)]
pub(super) struct Change {
    pub(super) path: String,
    pub(super) code: String,
    pub(super) unmerged: bool,
    pub(super) from: Option<String>,
}

/// `parsePorcelain`: `git status --porcelain=v1 -z`.
pub(super) fn parse_porcelain(raw: &str) -> Vec<Change> {
    let records: Vec<&str> = raw.split('\0').filter(|r| !r.is_empty()).collect();
    let mut out = vec![];
    let mut i = 0;
    while i < records.len() {
        let rec = records[i];
        i += 1;
        let at = |n: usize| rec.char_indices().nth(n).map(|(i, _)| i);
        let (Some(two), Some(three)) = (at(2), at(3)) else {
            continue;
        };
        let code = &rec[..two];
        let mut c = code.chars();
        let (x, y) = (c.next().unwrap_or(' '), c.next().unwrap_or(' '));
        let from = if x == 'R' || x == 'C' {
            i += 1;
            records.get(i - 1).map(|s| s.to_string())
        } else {
            None
        };
        out.push(Change {
            path: rec[three..].to_string(),
            code: code.to_string(),
            unmerged: x == 'U' || y == 'U' || (x == 'A' && y == 'A') || (x == 'D' && y == 'D'),
            from,
        });
    }
    out
}

#[derive(Serialize, Debug, PartialEq)]
pub(super) struct CommitRecord {
    pub(super) hash: String,
    pub(super) date: String,
    pub(super) subject: String,
}

/// `parseGitLog`: `git log --format=%x00%H%x09%aI%x09%s`.
pub(super) fn parse_git_log(raw: &str) -> Vec<CommitRecord> {
    raw.split('\0')
        .filter_map(|rec| {
            let mut f = rec.splitn(3, '\t');
            let (hash, date, subject) = (f.next()?, f.next()?, f.next()?);
            (!hash.is_empty()).then(|| CommitRecord {
                hash: hash.into(),
                date: date.into(),
                subject: subject.into(),
            })
        })
        .collect()
}

#[derive(Serialize, Debug, PartialEq)]
pub struct StashEntry {
    pub(super) sha: String,
    #[serde(rename = "ref")]
    pub(super) stash_ref: String,
    date: String,
    pub(super) branch: Option<String>,
    pub(super) message: String,
    pub(super) origin: &'static str,
}

/// `^(?:WIP on|On) ([^:]+): (.*)$` without a regex.
fn split_stash_subject(s: &str) -> Option<(&str, &str)> {
    let rest = s
        .strip_prefix("WIP on ")
        .or_else(|| s.strip_prefix("On "))?;
    let (branch, after) = rest.split_once(':')?;
    Some((branch, after.strip_prefix(' ')?)).filter(|(b, _)| !b.is_empty())
}

// [impl->req~git-430~1]
/// `parseStashList` from src/git/stash.ts.
pub(super) fn parse_stash_list(stdout: &str) -> Vec<StashEntry> {
    stdout
        .split('\0')
        .filter_map(|rec| {
            let line = rec.trim_start_matches('\n');
            let mut f = line.splitn(4, '\t');
            let (r, sha) = (f.next().unwrap_or(""), f.next().unwrap_or(""));
            if r.is_empty() || sha.is_empty() {
                return None;
            }
            let date = f.next().unwrap_or("");
            let subject = f.next().unwrap_or("");
            let (branch, message) = match split_stash_subject(subject) {
                Some((b, m)) => (Some(b.to_string()), m),
                None => (None, subject),
            };
            let origin = if message == BRANCH_SWITCH_STASH_MESSAGE {
                "branch-switch"
            } else if message.starts_with(MANUAL_STASH_PREFIX) {
                "sailor"
            } else {
                "other"
            };
            Some(StashEntry {
                sha: sha.into(),
                stash_ref: r.into(),
                date: date.into(),
                branch,
                message: message.into(),
                origin,
            })
        })
        .collect()
}

/// `parseAnnotationAuthors` from src/git/seatOwner.ts: newest author per file.
pub(super) fn parse_annotation_authors(stdout: &str, dir: &str) -> Map<String, Value> {
    let prefix = format!("{dir}/");
    let mut files = Map::new();
    for rec in stdout.split('\0') {
        let mut lines = rec.split('\n');
        let mut header = lines.next().unwrap_or("").split('\t');
        let (name, email) = (header.next().unwrap_or(""), header.next().unwrap_or(""));
        if name.is_empty() && email.is_empty() {
            continue;
        }
        for line in lines {
            if let Some(rel) = js_trim(line).strip_prefix(&prefix) {
                files
                    .entry(rel)
                    .or_insert_with(|| json!({ "name": name, "email": email }));
            }
        }
    }
    files
}

// [impl->req~scr-380~1]
/// `ownAnnotationPathMatcher`: does `<paperId>/<name>.json` belong to `raw`'s family?
pub(super) fn own_matcher(raw: &Value) -> impl Fn(&str) -> bool {
    let ids: HashSet<String> = raw
        .get("papers")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|p| Some(p.get("id")?.as_str()?.to_string()))
        .collect();
    let screening = truthy(raw.pointer("/config/screening"));
    let (consolidated, reviewer, marks) = if screening {
        ("screening-consolidated", "screening", "screening-marks")
    } else {
        ("consolidated", "reviewer", "marks")
    };
    let marks_consolidated = format!("{marks}-consolidated");
    move |rel: &str| {
        let Some((id, file)) = rel.split_once('/') else {
            return false;
        };
        let Some(name) = file.strip_suffix(".json") else {
            return false;
        };
        let numbered = |prefix: &str| {
            name.strip_prefix(prefix)
                .and_then(|r| r.strip_prefix('-'))
                .is_some_and(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()))
        };
        ids.contains(id)
            && (name == consolidated
                || numbered(reviewer)
                || name == marks_consolidated
                || numbered(marks))
    }
}

// [impl->req~git-170~1]
/// `ownAnnotationPathsIn`: changed paths (and rename sources) of this project's own files.
pub(super) fn own_annotation_paths_in(changes: &[Change], dir: &str, raw: &Value) -> Vec<String> {
    let matches = own_matcher(raw);
    let prefix = format!("{dir}/");
    let is_own = |p: &str| p.strip_prefix(&prefix).is_some_and(&matches);
    let mut out: Vec<String> = vec![];
    for c in changes {
        for p in std::iter::once(&c.path).chain(&c.from) {
            if is_own(p) && !out.contains(p) {
                out.push(p.clone());
            }
        }
    }
    out
}

/// `annotationsRelDir(relPath, annotationsDirOf(raw))`, git-style.
pub(super) fn annotations_rel_dir(rel_path: &str, raw: &Value) -> String {
    let name = annotations_dir_of(raw);
    let folder = if annotations_dir_ok(&name) {
        name.as_str()
    } else {
        DEFAULT_ANNOTATIONS_DIR
    };
    let parts: Vec<&str> = rel_path.split(['/', '\\']).collect();
    let dir = parts[..parts.len() - 1].join("/");
    if dir.is_empty() {
        folder.to_string()
    } else {
        format!("{dir}/{folder}")
    }
}

/// `projectAnnotationsRelDir`: as the working tree's project file names it.
pub(super) fn project_rel_dir(root: &Path, rel_path: &str) -> String {
    annotations_rel_dir(rel_path, &read_meta(&root.join(rel_path)))
}

/// `ownChangedAnnotationPaths`.
pub(super) fn own_changed_paths(
    root: &Path,
    rel_path: &str,
    meta_text: &str,
) -> Result<Vec<String>, String> {
    let raw: Value = serde_json::from_str(meta_text).map_err(err)?;
    let st = status_changes(root, true);
    if !st.ok {
        return Err(error_text(&st));
    }
    Ok(own_annotation_paths_in(
        &parse_porcelain(&st.stdout),
        &annotations_rel_dir(rel_path, &raw),
        &raw,
    ))
}

/// `mergeBlockingPaths`: tracked changes, plus untracked files in the annotations folder.
pub(super) fn merge_blocking_paths(changes: &[Change], dir: &str) -> Vec<String> {
    let prefix = format!("{dir}/");
    let feedback = format!("{FEEDBACK_DIR}/");
    changes
        .iter()
        .filter(|c| {
            c.code != "??"
                || c.path
                    .strip_prefix(&prefix)
                    .is_some_and(|r| r != FEEDBACK_DIR && !r.starts_with(&feedback))
        })
        .map(|c| c.path.clone())
        .collect()
}

// [impl->req~git-215~1]
pub(super) fn merge_blocking_dirty(root: &Path, rel_path: &str) -> Vec<String> {
    let st = status_changes(root, false);
    merge_blocking_paths(
        &parse_porcelain(&st.stdout),
        &project_rel_dir(root, rel_path),
    )
}
