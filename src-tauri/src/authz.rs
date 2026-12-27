//! Session authorization state (REQ-PLT-30) and the shared "real destination" checks.
//! Mirrors the module-level sets in electron/main.ts; nothing here is persisted.

use crate::paths::normalize;
use std::collections::{HashMap, HashSet};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

// [impl->req~plt-30~1]
#[derive(Default)]
pub(crate) struct Session {
    /// Directory PDFs resolve against (`projectDir`).
    pub(crate) project_dir: Option<PathBuf>,
    /// Stored `pdf` values the reviewer agreed to open outside `project_dir` (`allowedEscapes`).
    pub(crate) allowed_escapes: HashSet<String>,
    /// Project files opened or chosen via a dialog this session (`knownProjectPaths`).
    pub(crate) known_projects: HashSet<PathBuf>,
    /// PDFs returned by `pdf:pick`/`pdf:pickFolder` (`readablePdfPaths`).
    pub(crate) readable_pdfs: HashSet<PathBuf>,
    /// Targets chosen in an export dialog (`writableExportPaths`).
    pub(crate) writable_exports: HashSet<PathBuf>,
    /// `mtime:size` per file, per project, as last read or written (`projectFileStamps`).
    pub(crate) stamps: HashMap<PathBuf, HashMap<PathBuf, String>>,
    /// Repository roots resolved by `git:info` or created by `git:clone` (`knownGitRoots`).
    pub(crate) known_git_roots: HashSet<PathBuf>,
    /// What `project:sharedAnnotations` listed, per open project (`listedSplits`).
    pub(crate) listed_splits: HashMap<PathBuf, ListedSplit>,
    /// Split projects as `project:open` parsed them, for reading their papers in batches.
    pub(crate) heads: HashMap<PathBuf, Head>,
}

/// The parts of an opened split `project.json` a paper batch needs.
pub(crate) struct Head {
    /// Validated annotations folder name.
    pub(crate) folder: String,
    /// Paper ids the project lists.
    pub(crate) listed: HashSet<String>,
}

#[derive(Clone)]
pub(crate) struct ListedSplit {
    pub(crate) folder: String,
    /// Each listed project file and its stamp at listing time.
    pub(crate) projects: HashMap<PathBuf, Option<String>>,
    /// `<paperId>/<name>.json`, relative to `folder`.
    pub(crate) files: HashSet<String>,
}

impl Session {
    pub(crate) fn is_known(&self, project: &Path) -> bool {
        self.known_projects.contains(&normalize(project))
    }

    /// Remember `abs` as it is right now for `project` (`rememberStamp`).
    pub(crate) fn remember(&mut self, project: &Path, abs: &Path) {
        self.remember_stamps(project, [(abs.to_path_buf(), stamp(abs))]);
    }

    /// `remember` for stamps already taken.
    pub(crate) fn remember_stamps(
        &mut self,
        project: &Path,
        taken: impl IntoIterator<Item = (PathBuf, Option<String>)>,
    ) {
        let stamps = self.stamps.entry(normalize(project)).or_default();
        for (abs, s) in taken {
            match s {
                Some(s) => stamps.insert(normalize(&abs), s),
                None => stamps.remove(&normalize(&abs)),
            };
        }
    }
}

pub(crate) fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

/// Error text for the renderer.
pub(crate) fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

// [impl->req~plt-135~1]
pub(crate) fn stamp(abs: &Path) -> Option<String> {
    stamp_of(&std::fs::metadata(abs).ok()?)
}

/// `stamp` of metadata already read.
pub(crate) fn stamp_of(m: &std::fs::Metadata) -> Option<String> {
    let t = m
        .modified()
        .ok()?
        .duration_since(std::time::UNIX_EPOCH)
        .ok()?;
    Some(format!("{}:{}", t.as_nanos(), m.len()))
}

// [impl->req~plt-135~1]
/// `changedTargets` from src/model/fileStamps.ts.
pub(crate) fn changed(known: Option<&String>, now: Option<&String>) -> bool {
    match known {
        None => now.is_some(),
        Some(k) => now.is_some_and(|n| n != k),
    }
}

// [impl->req~plt-70~1]
/// `real` is `base` or below it, component-wise (`x === b || x.startsWith(b + sep)`).
pub(crate) fn within(real: &Path, base: &Path) -> bool {
    real.starts_with(base)
}

// [impl->req~plt-70~1]
/// `assertNotSymlink`: a missing file is fine, a link is refused.
pub(crate) fn assert_not_symlink(p: &Path) -> Result<(), String> {
    match std::fs::symlink_metadata(p) {
        Ok(m) if m.file_type().is_symlink() => Err(format!(
            "Refusing to write to \"{}\": it is a symbolic link, and writing would modify the file it points at instead.",
            p.display()
        )),
        Err(e) if e.kind() != io::ErrorKind::NotFound => Err(err(e)),
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // [utest->req~plt-135~1]
    #[test]
    fn changed_targets_rule() {
        let a = "1:2".to_string();
        let b = "3:4".to_string();
        assert!(!changed(None, None));
        assert!(changed(None, Some(&a)));
        assert!(!changed(Some(&a), Some(&a)));
        assert!(changed(Some(&a), Some(&b)));
        assert!(!changed(Some(&a), None));
    }
}
