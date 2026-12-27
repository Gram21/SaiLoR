//! Repository setup (`.gitattributes`/`.gitignore` managed blocks) and background fetch.

use super::runner::{
    detached_refusal, git, git_owned, run_git, GitRun, BACKGROUND_FETCH_TIMEOUT,
    NON_INTERACTIVE_ENV,
};
use super::validate::{assert_inside_root, assert_rel_path, assert_root};
use crate::authz::{assert_not_symlink, err, Session};
use crate::paths::{js_trim, write_atomic};
use crate::project::read_lossy;
use serde_json::{json, Value};
use std::io;
use std::path::Path;
use std::sync::Mutex;

// [impl->req~git-425~1]
/// `FETCH_COMMAND_KEYS` from src/git/fetchPolicy.ts (a regex git evaluates).
const FETCH_COMMAND_KEYS: &str = r"^(core\.(sshcommand|gitproxy|askpass)|credential\..*helper|remote\..*\.(uploadpack|receivepack)|include\.path|includeif\..*\.path)$";

// [impl->req~git-411~1]
const SETUP_AUTHOR: &str = "SaiLoR <noreply@sailor.invalid>";
const SETUP_COMMIT_MESSAGE: &str = "chore: configure git for SaiLoR annotation data\n\n\
Normalises JSON to LF so a Windows checkout does not rewrite every line,\n\
and stops git line-merging annotation files, which can combine two\n\
reviewers' answers into something clean and wrong. Also ignores the OS\n\
and editor droppings that would otherwise block a merge from inside\n\
SaiLoR by sitting untracked in the annotations folder.";
pub(super) const BLOCK_BEGIN: &str = "# >>> SaiLoR (managed) >>>";
pub(super) const BLOCK_END: &str = "# <<< SaiLoR (managed) <<<";
const ATTRIBUTES_BODY: &str =
    "# Annotation data is JSON that SaiLoR rewrites in full on every save.
#
# eol=lf: git's Windows default (core.autocrlf) would rewrite every line on
# checkout and back on commit, turning one reviewer on Windows into a source
# of whole-file diffs and phantom conflicts for the whole team.
#
# -merge: git's line merge can combine two reviewers' answers into something
# clean and wrong — valid JSON neither of them wrote. SaiLoR re-derives a
# merge from the committed revisions instead, so it never reads that result;
# this makes git conflict honestly for anyone merging outside the app.
*.json text eol=lf -merge";
const IGNORE_BODY: &str =
    "# Not just tidiness: SaiLoR refuses to merge while an untracked file sits in
# the annotations/ folder, so one of these dropped there by the Finder or
# Explorer blocks every pull until somebody deletes it by hand.
.DS_Store
Thumbs.db
desktop.ini
*~
.*.swp";

#[derive(Debug, PartialEq)]
pub(super) struct Managed {
    pub(super) text: String,
    pub(super) changed: bool,
    pub(super) had_existing: bool,
}

// [impl->req~git-410~1]
/// `applyManagedBlock` from src/git/repoSetup.ts.
pub(super) fn apply_managed_block(existing: Option<&str>, body: &str) -> Managed {
    let block = format!("{BLOCK_BEGIN}\n{body}\n{BLOCK_END}");
    let Some(existing) = existing.filter(|e| !js_trim(e).is_empty()) else {
        return Managed {
            text: format!("{block}\n"),
            changed: true,
            had_existing: false,
        };
    };
    if let (Some(start), Some(end)) = (existing.find(BLOCK_BEGIN), existing.find(BLOCK_END)) {
        if end > start {
            let text = format!(
                "{}{block}{}",
                &existing[..start],
                &existing[end + BLOCK_END.len()..]
            );
            return Managed {
                changed: text != existing,
                text,
                had_existing: true,
            };
        }
    }
    let sep = if existing.ends_with('\n') {
        "\n"
    } else {
        "\n\n"
    };
    Managed {
        text: format!("{existing}{sep}{block}\n"),
        changed: true,
        had_existing: true,
    }
}

// [impl->req~git-410~1]
/// `planRepoSetup`: (attributes, ignore, upToDate, needsConsent).
pub(super) fn plan_repo_setup(
    attributes: Option<&str>,
    ignore: Option<&str>,
) -> (Managed, Managed, bool, bool) {
    let a = apply_managed_block(attributes, ATTRIBUTES_BODY);
    let i = apply_managed_block(ignore, IGNORE_BODY);
    let changed = a.changed || i.changed;
    let consent = changed && ((a.changed && a.had_existing) || (i.changed && i.had_existing));
    (a, i, !changed, consent)
}

/// `setupPaths`: `.gitattributes` and `.gitignore` next to the project file.
pub(super) fn setup_paths(rel_path: &str) -> (String, String) {
    let rel = rel_path.replace(std::path::MAIN_SEPARATOR, "/");
    let prefix = match rel.rsplit_once('/') {
        Some((dir, _)) if !dir.is_empty() => format!("{dir}/"),
        _ => String::new(),
    };
    (
        format!("{prefix}.gitattributes"),
        format!("{prefix}.gitignore"),
    )
}

fn read_if_present(p: &Path) -> Result<Option<String>, String> {
    match read_lossy(p) {
        Ok(t) => Ok(Some(t)),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(err(e)),
    }
}

pub(super) fn repo_setup_status(
    session: &Mutex<Session>,
    root: &str,
    rel_path: &str,
) -> Result<Value, String> {
    let root = assert_root(session, root)?;
    assert_rel_path(rel_path)?;
    let (attributes, ignore) = setup_paths(rel_path);
    let (_, _, up_to_date, needs_consent) = plan_repo_setup(
        read_if_present(&root.join(&attributes))?.as_deref(),
        read_if_present(&root.join(&ignore))?.as_deref(),
    );
    Ok(json!({
        "upToDate": up_to_date,
        "needsConsent": needs_consent,
        "paths": [attributes, ignore],
    }))
}

// [impl->req~git-411~1]
pub(super) fn apply_repo_setup(
    session: &Mutex<Session>,
    root: &str,
    rel_path: &str,
) -> Result<GitRun, String> {
    let root = assert_root(session, root)?;
    assert_rel_path(rel_path)?;
    if let Some(d) = detached_refusal(&root) {
        return Ok(d);
    }
    let (attributes, ignore) = setup_paths(rel_path);
    let (abs_a, abs_i) = (root.join(&attributes), root.join(&ignore));
    let (a, i, up_to_date, _) = plan_repo_setup(
        read_if_present(&abs_a)?.as_deref(),
        read_if_present(&abs_i)?.as_deref(),
    );
    if up_to_date {
        return Ok(GitRun::done());
    }
    let mut written = vec![];
    for (plan, abs, rel) in [(a, abs_a, attributes), (i, abs_i, ignore)] {
        if plan.changed {
            assert_inside_root(&root, &abs)?;
            assert_not_symlink(&abs)?;
            write_atomic(&abs, plan.text).map_err(err)?;
            written.push(rel);
        }
    }
    let mut add: Vec<String> = vec!["add".into(), "--".into()];
    add.extend(written.iter().cloned());
    let added = git_owned(&root, &add);
    if !added.ok {
        return Ok(added);
    }
    let mut args: Vec<String> = [
        "commit",
        "--author",
        SETUP_AUTHOR,
        "-m",
        SETUP_COMMIT_MESSAGE,
        "--",
    ]
    .map(String::from)
    .into();
    args.extend(written);
    Ok(git_owned(&root, &args))
}

// [impl->req~git-425~1]
pub(super) fn background_fetch(session: &Mutex<Session>, root: &str) -> Result<Value, String> {
    let root = assert_root(session, root)?;
    let risky = git(
        &root,
        &[
            "config",
            "--local",
            "--name-only",
            "--get-regexp",
            FETCH_COMMAND_KEYS,
        ],
    );
    if risky.ok && !risky.out().is_empty() {
        return Ok(json!({ "fetched": false, "refused": true }));
    }
    let r = run_git(
        &["fetch", "--quiet"],
        Some(&root),
        BACKGROUND_FETCH_TIMEOUT,
        &NON_INTERACTIVE_ENV,
    );
    Ok(json!({ "fetched": r.ok, "refused": false }))
}
