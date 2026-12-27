//! Node `path` semantics the Electron handlers relied on, plus the `paths:*` commands.

use crate::authz::{lock, Session};
use ring::digest::{Context, SHA256};
use serde_json::Value;
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf, MAIN_SEPARATOR_STR};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use tauri::State;

static TEMP_COUNTER: AtomicU64 = AtomicU64::new(0);

/// Node's `path.resolve(base, rel)`: absolute, `.`/`..` folded lexically, no links followed.
pub(crate) fn resolve(base: &Path, rel: &Path) -> PathBuf {
    let joined = base.join(rel);
    let joined = std::path::absolute(&joined).unwrap_or(joined);
    let mut out = PathBuf::new();
    for c in joined.components() {
        match c {
            Component::CurDir => {}
            Component::ParentDir => {
                out.pop();
            }
            c => out.push(c),
        }
    }
    out
}

/// Node's `path.resolve(p)`.
pub(crate) fn normalize(p: &Path) -> PathBuf {
    resolve(p, Path::new(""))
}

fn temp_path(dest: &Path) -> PathBuf {
    let name = dest
        .file_name()
        .map_or_else(String::new, |n| n.to_string_lossy().into_owned());
    let n = TEMP_COUNTER.fetch_add(1, Ordering::Relaxed);
    dest.with_file_name(format!(".{name}.{}.{n}.tmp", std::process::id()))
}

fn write_temp(tmp: &Path, bytes: &[u8], private: bool) -> std::io::Result<()> {
    let mut opts = std::fs::OpenOptions::new();
    opts.write(true).create_new(true);
    #[cfg(unix)]
    if private {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    let mut f = opts.open(tmp)?;
    let res = (|| -> std::io::Result<()> {
        #[cfg(unix)]
        if private {
            use std::os::unix::fs::PermissionsExt;
            f.set_permissions(std::fs::Permissions::from_mode(0o600))?;
        }
        #[cfg(not(unix))]
        let _ = private;
        f.write_all(bytes)?;
        f.flush()
    })();
    drop(f);
    if res.is_err() {
        let _ = std::fs::remove_file(tmp);
    }
    res
}

fn write_atomic_inner(dest: &Path, bytes: &[u8], private: bool) -> std::io::Result<()> {
    if std::fs::metadata(dest).is_ok_and(|m| m.permissions().readonly()) {
        return Err(std::io::Error::from(std::io::ErrorKind::PermissionDenied));
    }
    let tmp = temp_path(dest);
    write_temp(&tmp, bytes, private)?;
    std::fs::rename(&tmp, dest).inspect_err(|_| {
        let _ = std::fs::remove_file(&tmp);
    })
}

/// Writes beside `dest` and renames over it, so a failed write never leaves a truncated file.
pub(crate) fn write_atomic(dest: &Path, bytes: impl AsRef<[u8]>) -> std::io::Result<()> {
    write_atomic_inner(dest, bytes.as_ref(), false)
}

/// Like `write_atomic`, setting `0o600` permissions on Unix and cleaning up `.tmp` on failure.
pub(crate) fn write_atomic_private(dest: &Path, bytes: impl AsRef<[u8]>) -> std::io::Result<()> {
    write_atomic_inner(dest, bytes.as_ref(), true)
}

/// Like `write_atomic`, refusing to overwrite an existing file or symlink (`AlreadyExists`).
pub(crate) fn write_atomic_new(dest: &Path, bytes: impl AsRef<[u8]>) -> std::io::Result<()> {
    if std::fs::symlink_metadata(dest).is_ok() {
        return Err(std::io::Error::from(std::io::ErrorKind::AlreadyExists));
    }
    let tmp = temp_path(dest);
    write_temp(&tmp, bytes.as_ref(), false)?;
    match std::fs::hard_link(&tmp, dest) {
        Ok(()) => {
            let _ = std::fs::remove_file(&tmp);
            Ok(())
        }
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
            let _ = std::fs::remove_file(&tmp);
            Err(e)
        }
        Err(_) => {
            if std::fs::symlink_metadata(dest).is_ok() {
                let _ = std::fs::remove_file(&tmp);
                return Err(std::io::Error::from(std::io::ErrorKind::AlreadyExists));
            }
            std::fs::rename(&tmp, dest).inspect_err(|_| {
                let _ = std::fs::remove_file(&tmp);
            })
        }
    }
}

/// Node's `path.dirname(p)` for the absolute paths the renderer sends.
pub(crate) fn dir_of(p: &Path) -> &Path {
    p.parent().unwrap_or(p)
}

// [impl->req~plt-190~1]
/// Native separators to `/`, like `.split(path.sep).join('/')`.
pub(crate) fn slashed(p: &Path) -> String {
    p.to_string_lossy().replace(MAIN_SEPARATOR_STR, "/")
}

/// JavaScript's `String.prototype.trim` (whitespace plus UTF-8 BOM `\u{feff}`).
pub(crate) fn js_trim(s: &str) -> &str {
    s.trim_matches(|c: char| c.is_whitespace() || c == '\u{feff}')
}

/// JavaScript truthiness of a JSON value.
pub(crate) fn truthy(v: Option<&Value>) -> bool {
    match v {
        None | Some(Value::Null) => false,
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_f64().is_some_and(|f| f != 0.0),
        Some(Value::String(s)) => !s.is_empty(),
        Some(_) => true,
    }
}

/// Lowercase hexadecimal encoding of `bytes`.
pub(crate) fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Lowercase hex SHA-256 digest of a file.
pub(crate) fn sha256_file(path: &Path) -> std::io::Result<String> {
    let mut file = std::fs::File::open(path)?;
    let mut ctx = Context::new(&SHA256);
    let mut buf = vec![0u8; 1 << 18];
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            return Ok(hex(ctx.finish().as_ref()));
        }
        ctx.update(&buf[..n]);
    }
}

#[cfg(windows)]
fn same(a: &Component, b: &Component) -> bool {
    a.as_os_str().to_string_lossy().to_lowercase() == b.as_os_str().to_string_lossy().to_lowercase()
}

#[cfg(not(windows))]
fn same(a: &Component, b: &Component) -> bool {
    a == b
}

// [impl->req~plt-190~1]
/// Node's `path.relative(from, to)`, `/`-separated. Another drive yields `to` itself.
pub(crate) fn relative(from: &Path, to: &Path) -> String {
    let (from, to) = (normalize(from), normalize(to));
    let a: Vec<_> = from.components().collect();
    let b: Vec<_> = to.components().collect();
    let common = a.iter().zip(&b).take_while(|(x, y)| same(x, y)).count();
    if common == 0 {
        return slashed(&to);
    }
    let mut out = PathBuf::new();
    for _ in common..a.len() {
        out.push("..");
    }
    for c in &b[common..] {
        out.push(c);
    }
    slashed(&out)
}

#[tauri::command]
pub async fn paths_relative(
    from_file: String,
    to_files: Vec<String>,
) -> Result<Vec<String>, String> {
    let from_dir = dir_of(Path::new(&from_file));
    Ok(to_files
        .iter()
        .map(|t| relative(from_dir, Path::new(t)))
        .collect())
}

// [impl->req~plt-80~1]
#[tauri::command]
pub async fn paths_rebase(
    from_file: String,
    to_file: String,
    rels: Vec<String>,
) -> Result<Vec<String>, String> {
    let (from_dir, to_dir) = (dir_of(Path::new(&from_file)), dir_of(Path::new(&to_file)));
    Ok(rels
        .iter()
        .map(|r| relative(to_dir, &resolve(from_dir, Path::new(r))))
        .collect())
}

#[tauri::command]
pub async fn paths_absolute(from_file: String, rels: Vec<String>) -> Result<Vec<String>, String> {
    let from_dir = dir_of(Path::new(&from_file));
    Ok(rels
        .iter()
        .map(|r| resolve(from_dir, Path::new(r)).display().to_string())
        .collect())
}

/// A fresh file next to a project this session knows; registered as a save target.
fn sibling(session: &Mutex<Session>, source_file: &str, file_name: &str) -> Result<String, String> {
    let source = Path::new(source_file);
    if !lock(session).is_known(source) {
        return Err(format!(
            "\"{source_file}\" is not a project this session has open."
        ));
    }
    let safe = Path::new(file_name).file_name().and_then(|n| n.to_str());
    if safe != Some(file_name) {
        return Err(format!("\"{file_name}\" is not a valid file name."));
    }
    let result = dir_of(source).join(file_name);
    lock(session).known_projects.insert(normalize(&result));
    Ok(result.display().to_string())
}

#[tauri::command]
pub async fn paths_sibling(
    session: State<'_, Mutex<Session>>,
    source_file: String,
    file_name: String,
) -> Result<String, String> {
    sibling(&session, &source_file, &file_name)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolve_folds_dots_and_keeps_root() {
        let root = normalize(Path::new("/"));
        assert_eq!(
            resolve(&root.join("a/b"), Path::new("../c/./d")),
            root.join("a/c/d")
        );
        assert_eq!(resolve(&root, Path::new("../../x")), root.join("x"));
        assert_eq!(resolve(&root.join("a"), &root.join("z")), root.join("z"));
    }

    // [utest->req~plt-190~1]
    #[test]
    fn relative_matches_node() {
        let r = normalize(Path::new("/"));
        assert_eq!(
            relative(&r.join("p"), &r.join("p/pdfs/a.pdf")),
            "pdfs/a.pdf"
        );
        assert_eq!(relative(&r.join("p/q"), &r.join("p/x/a.pdf")), "../x/a.pdf");
        assert_eq!(relative(&r.join("p"), &r.join("p")), "");
        assert_eq!(relative(&r.join("p/q"), &r.join("p")), "..");
    }

    #[test]
    fn rebase_and_absolute() {
        let r = normalize(Path::new("/"));
        let from = r.join("old/proj.json").display().to_string();
        let to = r.join("new/deep/proj.json").display().to_string();
        let rebased = tauri::async_runtime::block_on(paths_rebase(
            from.clone(),
            to,
            vec!["pdfs/a.pdf".into()],
        ))
        .unwrap();
        assert_eq!(rebased, ["../../old/pdfs/a.pdf"]);
        let abs = tauri::async_runtime::block_on(paths_absolute(from, vec!["../x/./a.pdf".into()]))
            .unwrap();
        assert_eq!(abs, [r.join("x").join("a.pdf").display().to_string()]);
    }

    #[cfg(not(windows))]
    #[test]
    fn backslash_is_a_plain_character_on_posix() {
        assert_eq!(
            relative(Path::new("/p"), Path::new("/p/a\\b.pdf")),
            "a\\b.pdf"
        );
    }

    // [utest->req~plt-190~1]
    #[cfg(windows)]
    #[test]
    fn windows_separators_case_and_drives() {
        assert_eq!(
            relative(Path::new(r"C:\p"), Path::new(r"c:\P\pdfs\a.pdf")),
            "pdfs/a.pdf"
        );
        assert_eq!(
            relative(Path::new(r"C:\p"), Path::new("C:/p/x/../b.pdf")),
            "b.pdf"
        );
        assert_eq!(
            relative(Path::new(r"C:\p"), Path::new(r"D:\x\a.pdf")),
            "D:/x/a.pdf"
        );
        assert_eq!(
            resolve(Path::new(r"C:\p"), Path::new("a/b.pdf")),
            PathBuf::from(r"C:\p\a\b.pdf")
        );
    }

    #[test]
    fn sibling_requires_known_source_and_plain_name() {
        let session = Mutex::new(Session::default());
        let src = normalize(Path::new("/proj/a.json")).display().to_string();
        assert!(sibling(&session, &src, "b.json").is_err());
        lock(&session)
            .known_projects
            .insert(normalize(Path::new(&src)));
        for bad in ["", "..", ".", "sub/b.json", "../b.json"] {
            assert!(sibling(&session, &src, bad).is_err(), "{bad}");
        }
        let made = sibling(&session, &src, "b.json").unwrap();
        assert!(lock(&session).is_known(Path::new(&made)));
    }

    #[test]
    fn atomic_writes_trim_truthy_and_sha256() {
        let dir = std::env::temp_dir().join(format!("sailor-paths-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();

        let p = dir.join("secret.json");
        write_atomic_private(&p, b"abc").unwrap();
        assert_eq!(std::fs::read(&p).unwrap(), b"abc");
        #[cfg(unix)]
        assert_eq!(
            std::os::unix::fs::PermissionsExt::mode(&std::fs::metadata(&p).unwrap().permissions())
                & 0o777,
            0o600
        );
        assert_eq!(
            sha256_file(&p).unwrap(),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );

        let n = dir.join("once.json");
        write_atomic_new(&n, b"1").unwrap();
        assert_eq!(
            write_atomic_new(&n, b"2").unwrap_err().kind(),
            std::io::ErrorKind::AlreadyExists
        );
        assert_eq!(std::fs::read(&n).unwrap(), b"1");

        assert_eq!(js_trim("\u{feff} hi \n"), "hi");
        assert!(!truthy(None));
        assert!(!truthy(Some(&serde_json::json!(0))));
        assert!(!truthy(Some(&serde_json::json!(""))));
        assert!(truthy(Some(&serde_json::json!(1))));
        assert!(truthy(Some(&serde_json::json!({}))));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
