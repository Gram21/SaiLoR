//! Trust-boundary validators (src/git/relpath.ts, ref.ts, url.ts) and root checks.

use crate::authz::{err, lock, within, Session};
use crate::paths::{dir_of, js_trim, normalize};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

// [impl->req~git-70~1]
/// `relPathProblem`: `None` when `p` is a safe repo-relative path.
pub(super) fn rel_path_problem(p: &str) -> Option<&'static str> {
    if p.is_empty() {
        return Some("empty");
    }
    if p.contains(['\0', '\r', '\n']) {
        return Some("control-char");
    }
    let b = p.as_bytes();
    if (b.len() >= 2 && b[0].is_ascii_alphabetic() && b[1] == b':') || p.starts_with(['/', '\\']) {
        return Some("absolute");
    }
    let segments: Vec<&str> = p.split(['/', '\\']).collect();
    if segments.contains(&"..") {
        return Some("traversal");
    }
    if segments.iter().all(|s| s.is_empty() || *s == ".") {
        return Some("empty");
    }
    if segments.iter().any(|s| {
        let name = js_trim(s.split(':').next().unwrap_or(""))
            .to_lowercase()
            .trim_end_matches(['.', ' '])
            .to_string();
        name == ".git"
            || name
                .strip_prefix("git~")
                .is_some_and(|d| !d.is_empty() && d.bytes().all(|b| b.is_ascii_digit()))
    }) {
        return Some("dot-git");
    }
    None
}

// [impl->req~git-80~1]
/// `refProblem`: `None` when `r` is a safe branch name.
pub(super) fn ref_problem(r: &str) -> Option<&'static str> {
    if r.is_empty() {
        return Some("empty");
    }
    if r.starts_with('-') {
        return Some("option-like");
    }
    if r.chars().any(|c| c < '\u{20}' || c == '\u{7f}') {
        return Some("control-char");
    }
    let bad = r
        .chars()
        .any(|c| c.is_whitespace() || c == '\u{feff}' || "~^:?*[\\".contains(c))
        || r.contains("..")
        || r.contains("@{")
        || r.starts_with('/')
        || r.ends_with('/')
        || r.contains("//")
        || r.ends_with('.')
        || r.split('/')
            .any(|s| s.is_empty() || s.starts_with('.') || s.ends_with(".lock"));
    bad.then_some("bad-syntax")
}

const ALLOWED_SCHEMES: [&str; 6] = [
    "https://",
    "http://",
    "ssh://",
    "git://",
    "git+ssh://",
    "file://",
];

fn is_word(c: char) -> bool {
    c.is_ascii_alphanumeric() || c == '_'
}

/// `SCP_LIKE`: `^[\w.+-]+@[\w.-]+:(?!\/)`.
fn scp_like(url: &str) -> bool {
    let Some((user, rest)) = url.split_once('@') else {
        return false;
    };
    let host_len = rest
        .find(|c: char| !(is_word(c) || c == '.' || c == '-'))
        .unwrap_or(rest.len());
    !user.is_empty()
        && user.chars().all(|c| is_word(c) || ".+-".contains(c))
        && host_len > 0
        && rest[host_len..].starts_with(':')
        && !rest[host_len + 1..].starts_with('/')
}

/// `WINDOWS_PATH`: `^[A-Za-z]:[\\/]`.
fn windows_path(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() >= 3 && b[0].is_ascii_alphabetic() && b[1] == b':' && matches!(b[2], b'\\' | b'/')
}

/// `REMOTE_HELPER`: `^[A-Za-z0-9+.-]*::`.
fn remote_helper(s: &str) -> bool {
    let n = s
        .find(|c: char| !(c.is_ascii_alphanumeric() || "+.-".contains(c)))
        .unwrap_or(s.len());
    s[n..].starts_with("::")
}

// [impl->req~git-60~1]
/// `validateGitUrl`: `None` when acceptable, else the message to show.
pub(super) fn validate_git_url(raw: &str) -> Option<&'static str> {
    let url = js_trim(raw);
    if url.is_empty() {
        return Some("Enter the repository URL.");
    }
    if url.contains(['\0', '\r', '\n']) {
        return Some("The URL contains a line break or a null byte.");
    }
    if url.starts_with('-') {
        return Some("A URL cannot start with \"-\" — git would read it as an option.");
    }
    if remote_helper(url) {
        return Some("Remote-helper URLs (\"ext::…\") are not accepted: they make git run a program named by the URL.");
    }
    let lower = url.to_lowercase();
    if ALLOWED_SCHEMES.iter().any(|s| lower.starts_with(s))
        || scp_like(url)
        || url.starts_with('/')
        || windows_path(url)
    {
        return None;
    }
    Some("Use an https://, ssh://, git:// or file:// URL, a git@host:org/repo path, or an absolute path to a local repository.")
}

// [impl->req~git-60~1]
/// `validateClonePath`.
pub(super) fn validate_clone_path(dest: &str) -> Option<&'static str> {
    let d = js_trim(dest);
    if d.is_empty() {
        return Some("Choose where to clone the repository.");
    }
    if d.contains(['\0', '\r', '\n']) {
        return Some("The destination contains a line break or a null byte.");
    }
    if d.starts_with('-') {
        return Some("A destination cannot start with \"-\" — git would read it as an option.");
    }
    if !(d.starts_with('/') || windows_path(d)) {
        return Some("The destination must be an absolute path.");
    }
    None
}

// [impl->req~git-70~1]
pub(super) fn assert_rel_path(p: &str) -> Result<(), String> {
    match rel_path_problem(p) {
        Some(why) => Err(format!("Refusing to act on the path \"{p}\" ({why}).")),
        None => Ok(()),
    }
}

// [impl->req~git-80~1]
pub(super) fn assert_ref(r: &str) -> Result<(), String> {
    match ref_problem(r) {
        Some(why) => Err(format!("Refusing to act on the ref \"{r}\" ({why}).")),
        None => Ok(()),
    }
}

// [impl->req~git-480~1]
/// A stash is named by commit sha across IPC.
pub(super) fn assert_sha(sha: &str) -> Result<(), String> {
    let hex = sha.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'));
    if hex && (sha.len() == 40 || sha.len() == 64) {
        Ok(())
    } else {
        Err("Not a valid stash id.".into())
    }
}

// [impl->req~git-90~1]
/// `assertRoot`: `root` came from `git:info` or `git:clone` this session.
pub(super) fn assert_root(session: &Mutex<Session>, root: &str) -> Result<PathBuf, String> {
    let p = normalize(Path::new(root));
    if lock(session).known_git_roots.contains(&p) {
        Ok(p)
    } else {
        Err(format!(
            "Refusing to act on \"{root}\": not a repository this session opened."
        ))
    }
}

/// `assertInsideRoot`: the real parent folder of `file` lies inside `root`.
pub(super) fn assert_inside_root(root: &Path, file: &Path) -> Result<(), String> {
    let base = root.canonicalize().map_err(err)?;
    let parent = match dir_of(file).canonicalize() {
        Ok(p) => p,
        Err(e) if e.kind() == io::ErrorKind::NotFound => {
            return Err(format!(
                "Refusing to write to \"{}\": its folder does not exist.",
                file.display()
            ))
        }
        Err(e) => return Err(err(e)),
    };
    if !within(&parent, &base) {
        return Err(format!(
            "Refusing to write to \"{}\": it resolves to \"{}\", outside the repository.",
            file.display(),
            parent.display()
        ));
    }
    Ok(())
}
