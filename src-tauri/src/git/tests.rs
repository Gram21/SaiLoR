use super::branch::{
    branch_delete, branch_switch_abort, branch_switch_begin, branch_switch_finish, branches,
    checkout,
};
use super::merge::{merge_begin, merge_preview, pull_abort, pull_begin, pull_finish, undo_merge};
use super::parse::{
    annotations_rel_dir, merge_blocking_paths, own_annotation_paths_in, own_matcher,
    parse_annotation_authors, parse_git_log, parse_porcelain, parse_stash_list, Change,
    CommitRecord, BRANCH_SWITCH_STASH_MESSAGE,
};
use super::runner::{error_text, run_git, run_git_capped, GitRun, TIMEOUT};
use super::setup::{
    apply_managed_block, apply_repo_setup, background_fetch, plan_repo_setup, repo_setup_status,
    setup_paths, BLOCK_BEGIN, BLOCK_END,
};
use super::snapshot::{
    annotation_authors, clone, commit, commit_partial, discard_file, head_content, info,
    last_commit_message, log_begin, log_diff, push, status, working_content, write_working,
    Contents,
};
use super::stash::{stash_branch, stash_drop, stash_list, stash_push, stash_restore};
use super::validate::{
    assert_inside_root, assert_sha, ref_problem, rel_path_problem, validate_clone_path,
    validate_git_url,
};
use crate::authz::Session;
use crate::project::{self, tests::tmp, FileText, SaveFile};
use serde_json::{json, Value};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

// [utest->req~git-530~1]
#[test]
fn output_over_the_cap_fails_without_data() {
    let r = run_git_capped(&["--version"], None, TIMEOUT, &[], 4);
    assert!(!r.ok);
    assert_eq!(r.code, None);
    assert_eq!(r.stdout, "");
    assert_eq!(r.stderr, "git output exceeded 32 MB.");
    let r = run_git_capped(&["--version"], None, TIMEOUT, &[], 4096);
    assert!(r.ok && r.stdout.starts_with("git version"));
}

// ---- Vectors shared with src/git/*.test.ts ----

// [utest->req~git-70~1]
#[test]
fn rel_path_vectors() {
    for p in [
        "project.json",
        "papers/a.json",
        "a/b/c/d.json",
        "my.git/x",
        "..git/x",
        "git/x",
    ] {
        assert_eq!(rel_path_problem(p), None, "{p}");
    }
    let cases = [
        ("../x", "traversal"),
        ("a/../../x", "traversal"),
        ("..\\..\\Users\\victim\\.bashrc", "traversal"),
        ("/etc/passwd", "absolute"),
        ("C:\\Windows\\x", "absolute"),
        ("c:/Windows/x", "absolute"),
        ("\\\\server\\share\\x", "absolute"),
        ("a\0b", "control-char"),
        ("a\nb", "control-char"),
        ("a\rb", "control-char"),
        (".git/config", "dot-git"),
        (".git/hooks/pre-commit", "dot-git"),
        ("a/.git/config", "dot-git"),
        (".GIT/hooks/pre-commit", "dot-git"),
        (".Git/config", "dot-git"),
        (".git./config", "dot-git"),
        (".git /config", "dot-git"),
        (" .git/config", "dot-git"),
        (".GIT. ./config", "dot-git"),
        ("GIT~1/config", "dot-git"),
        ("a/git~12/config", "dot-git"),
        (".git::$INDEX_ALLOCATION/config", "dot-git"),
        (".", "empty"),
        ("./", "empty"),
        ("", "empty"),
    ];
    for (p, want) in cases {
        assert_eq!(rel_path_problem(p), Some(want), "{p:?}");
    }
}

// [utest->req~git-80~1]
#[test]
fn ref_vectors() {
    for r in [
        "main",
        "feature/x",
        "origin/main",
        "origin/feature/nested/x",
        "v1.6.2",
        "a_b-c",
    ] {
        assert_eq!(ref_problem(r), None, "{r}");
    }
    let mut cases = vec![
        ("", "empty"),
        ("--upload-pack=touch /tmp/pwn", "option-like"),
        ("-x", "option-like"),
        ("ma\nin", "control-char"),
        ("ma\tin", "control-char"),
        ("main\x7f", "control-char"),
        ("origin/.hidden/x", "bad-syntax"),
        ("origin/x.lock/y", "bad-syntax"),
        (".git", "bad-syntax"),
    ];
    for r in [
        "main^",
        "main~1",
        "main..other",
        "main:path/to/file",
        "main@{1}",
        "a b",
        "a?b",
        "a*b",
        "a[b",
        "a\\b",
        "/main",
        "main/",
        "a//b",
        "main.",
        "main.lock",
    ] {
        cases.push((r, "bad-syntax"));
    }
    for (r, want) in cases {
        assert_eq!(ref_problem(r), Some(want), "{r:?}");
    }
}

// [utest->req~git-60~1]
#[test]
fn url_vectors() {
    for u in [
        "https://github.com/Gram21/SaiLoR.git",
        "http://example.com/repo.git",
        "ssh://git@host:2222/a/b.git",
        "git://example.com/repo.git",
        "file:///abs/repo",
        "git@github.com:Gram21/SaiLoR.git",
        "/abs/local/repo",
        "C:\\repos\\x",
        "  https://github.com/Gram21/SaiLoR.git  ",
        "ssh://git@host/a/b.git",
    ] {
        assert_eq!(validate_git_url(u), None, "{u}");
    }
    let cases = [
        ("", "Enter the repository URL."),
        ("   ", "Enter the repository URL."),
        ("-x", "would read it as an option"),
        ("--upload-pack=/bin/sh", "would read it as an option"),
        ("ext::sh -c whoami", "emote-helper"),
        ("EXT::sh -c whoami", "emote-helper"),
        ("transport::addr", "emote-helper"),
        ("https://host/a\nb", "line break"),
        ("https://host/a\0b", "null byte"),
        ("notaurl", "Use an https"),
        ("git@host:/abs", "Use an https"),
    ];
    for (u, want) in cases {
        let got = validate_git_url(u).unwrap_or("");
        assert!(got.contains(want), "{u:?}: {got}");
    }
    assert_eq!(validate_clone_path("/Users/me/repos/x"), None);
    assert_eq!(validate_clone_path("C:\\Users\\me\\repos\\x"), None);
    for (d, want) in [
        ("repos/x", "absolute"),
        ("", "Choose where"),
        ("-x", "would read it as an option"),
        ("/tmp/a\nb", "line break"),
    ] {
        assert!(validate_clone_path(d).unwrap_or("").contains(want), "{d:?}");
    }
}

fn change(path: &str, code: &str) -> Change {
    Change {
        path: path.into(),
        code: code.into(),
        unmerged: false,
        from: None,
    }
}

// [utest->req~git-120~1]
#[test]
fn porcelain_and_log_parsers() {
    assert_eq!(
        parse_porcelain(" M review.json\0"),
        [change("review.json", " M")]
    );
    assert_eq!(
        parse_porcelain("?? pdfs/new.pdf\0"),
        [change("pdfs/new.pdf", "??")]
    );
    let renamed = parse_porcelain("R  new.json\0old.json\0?? extra.pdf\0");
    assert_eq!(renamed.len(), 2);
    assert_eq!(renamed[0].from.as_deref(), Some("old.json"));
    assert_eq!(renamed[1].path, "extra.pdf");
    assert!(parse_porcelain("UU a.json\0")[0].unmerged);
    assert!(parse_porcelain("AA a.json\0")[0].unmerged);
    assert!(!parse_porcelain(" M a.json\0")[0].unmerged);
    assert!(parse_porcelain("").is_empty());
    assert!(parse_porcelain(" M\0").is_empty());
    assert_eq!(
        parse_porcelain(" M my review.json\0")[0].path,
        "my review.json"
    );

    let log = parse_git_log("\0abc\t2026-01-01T00:00:00Z\tFix: a\tb\n\0bad\0");
    assert_eq!(
        log,
        [CommitRecord {
            hash: "abc".into(),
            date: "2026-01-01T00:00:00Z".into(),
            subject: "Fix: a\tb\n".into()
        }]
    );

    let err_of = |stderr: &str, stdout: &str, code| {
        error_text(&GitRun {
            ok: false,
            code,
            stdout: stdout.into(),
            stderr: stderr.into(),
        })
    };
    assert_eq!(err_of("fatal: x", "noise", Some(1)), "fatal: x\nnoise");
    assert_eq!(
        err_of(" ", "nothing to commit", Some(1)),
        "nothing to commit"
    );
    assert_eq!(err_of("", "", None), "git could not be started.");
    assert_eq!(err_of("", "", Some(2)), "git exited with code 2.");
}

// [utest->req~git-430~1]
#[test]
fn stash_list_parser() {
    let rec = |r: &str, sha: &str, d: &str, s: &str| format!("{r}\t{sha}\t{d}\t{s}\0\n");
    let list = parse_stash_list(&format!(
        "{}{}{}garbage\0",
        rec(
            "stash@{0}",
            "abc",
            "d0",
            "On main: sailor stash: note: see\tabove"
        ),
        rec("stash@{1}", "def", "d1", "WIP on feature: 1a2b3c4 Fix typo"),
        rec(
            "stash@{2}",
            "aaa",
            "d2",
            &format!("On main: {BRANCH_SWITCH_STASH_MESSAGE}")
        ),
    ));
    assert_eq!(list.len(), 3);
    assert_eq!(list[0].branch.as_deref(), Some("main"));
    assert_eq!(list[0].message, "sailor stash: note: see\tabove");
    assert_eq!(list[0].origin, "sailor");
    assert_eq!(list[1].branch.as_deref(), Some("feature"));
    assert_eq!(list[1].message, "1a2b3c4 Fix typo");
    assert_eq!(list[1].origin, "other");
    assert_eq!(list[2].origin, "branch-switch");
    assert_eq!(list[2].stash_ref, "stash@{2}");
    assert!(parse_stash_list("").is_empty());
    let odd = parse_stash_list("stash@{0}\tx\td\tsomething else\0");
    assert_eq!(
        (odd[0].branch.as_ref(), odd[0].message.as_str()),
        (None, "something else")
    );
}

// [utest->req~git-510~1]
#[test]
fn annotation_authors_parser() {
    let out = "\0Ann\tann@x\n\nannotations/p1/reviewer-1.json\nother/x.json\n\0Bob\tbob@x\n\nannotations/p1/reviewer-1.json\nannotations/p2/reviewer-1.json\n";
    let files = parse_annotation_authors(out, "annotations");
    assert_eq!(
        files["p1/reviewer-1.json"],
        json!({"name":"Ann","email":"ann@x"})
    );
    assert_eq!(
        files["p2/reviewer-1.json"],
        json!({"name":"Bob","email":"bob@x"})
    );
    assert_eq!(files.len(), 2);
}

fn project(papers: &[&str], screening: bool) -> Value {
    let ps: Vec<Value> = papers.iter().map(|id| json!({ "id": id })).collect();
    let cfg = if screening {
        json!({"reasons":["x"]})
    } else {
        Value::Null
    };
    json!({ "config": { "screening": cfg }, "papers": ps })
}

// [utest->req~dat-172~1]
// [utest->req~git-170~1]
#[test]
fn own_annotation_path_vectors() {
    let m = own_matcher(&project(&["p1"], false));
    for p in [
        "p1/consolidated.json",
        "p1/reviewer-1.json",
        "p1/reviewer-2.json",
        "p1/marks-consolidated.json",
        "p1/marks-1.json",
    ] {
        assert!(m(p), "{p}");
    }
    for p in [
        "p2/consolidated.json",
        "p2/reviewer-1.json",
        "p1/notes.txt",
        "p1/reviewer-x.json",
        "p1.json",
        "consolidated.json",
        "p1/screening-1.json",
        "p1/screening-marks-1.json",
        "p1/reviewer-.json",
    ] {
        assert!(!m(p), "{p}");
    }
    let s = own_matcher(&project(&["p1"], true));
    for p in [
        "p1/screening-consolidated.json",
        "p1/screening-1.json",
        "p1/screening-marks-1.json",
    ] {
        assert!(s(p), "{p}");
    }
    for p in [
        "p1/consolidated.json",
        "p1/reviewer-1.json",
        "p1/marks-1.json",
    ] {
        assert!(!s(p), "{p}");
    }
    for raw in [
        Value::Null,
        json!({}),
        json!({"papers":"not-an-array"}),
        json!({"papers":[{"id":42}]}),
    ] {
        assert!(!own_matcher(&raw)("p1/consolidated.json"));
    }

    let changes: Vec<Change> = [
        "annotations/p1/consolidated.json",
        "annotations/p1/reviewer-2.json",
        "annotations/q9/consolidated.json",
        "annotations/p1/notes.txt",
        "papers/p1.pdf",
    ]
    .map(|p| change(p, " M"))
    .into();
    assert_eq!(
        own_annotation_paths_in(&changes, "annotations", &project(&["p1"], false)),
        [
            "annotations/p1/consolidated.json",
            "annotations/p1/reviewer-2.json"
        ]
    );
    let renamed = [Change {
        from: Some("annotations/p1/reviewer-1.json".into()),
        ..change("annotations/p1/reviewer-2.json", "R ")
    }];
    assert_eq!(
        own_annotation_paths_in(&renamed, "annotations", &project(&["p1"], false)),
        [
            "annotations/p1/reviewer-2.json",
            "annotations/p1/reviewer-1.json"
        ]
    );
    assert!(own_annotation_paths_in(
        &[change("annotations/p2/", "??")],
        "annotations",
        &project(&["p2"], false)
    )
    .is_empty());
}

// [utest->req~git-215~1]
#[test]
fn rel_dir_and_merge_blocking() {
    assert_eq!(
        annotations_rel_dir("project.json", &Value::Null),
        "annotations"
    );
    assert_eq!(
        annotations_rel_dir("reviews/project.json", &Value::Null),
        "reviews/annotations"
    );
    assert_eq!(
        annotations_rel_dir("a/b/c/project.json", &Value::Null),
        "a/b/c/annotations"
    );
    assert_eq!(
        annotations_rel_dir("reviews\\project.json", &Value::Null),
        "reviews/annotations"
    );
    assert_eq!(
        annotations_rel_dir("r/p.json", &json!({"annotationsDir":"x"})),
        "r/x"
    );
    assert_eq!(
        annotations_rel_dir("r/p.json", &json!({"annotationsDir":"../x"})),
        "r/annotations"
    );

    let tracked = [change("project.json", " M"), change("papers/a.pdf", "M ")];
    assert_eq!(
        merge_blocking_paths(&tracked, "annotations"),
        ["project.json", "papers/a.pdf"]
    );
    let untracked = [
        change("annotations/p5/reviewer-2.json", "??"),
        change("notes.md", "??"),
        change("annotations/feedback/run.json", "??"),
        change("annotations/feedback", "??"),
    ];
    assert_eq!(
        merge_blocking_paths(&untracked, "annotations"),
        ["annotations/p5/reviewer-2.json"]
    );
    let nested = [
        change("sub/annotations/p1/consolidated.json", "??"),
        change("other/annotations/p1/consolidated.json", "??"),
    ];
    assert_eq!(
        merge_blocking_paths(&nested, "sub/annotations"),
        ["sub/annotations/p1/consolidated.json"]
    );
}

#[test]
fn managed_block_converges() {
    let fresh = apply_managed_block(None, "x");
    assert_eq!(fresh.text, format!("{BLOCK_BEGIN}\nx\n{BLOCK_END}\n"));
    assert!(fresh.changed && !fresh.had_existing);
    assert!(!apply_managed_block(Some("  \n"), "x").had_existing);
    let appended = apply_managed_block(Some("mine"), "x");
    assert_eq!(
        appended.text,
        format!("mine\n\n{BLOCK_BEGIN}\nx\n{BLOCK_END}\n")
    );
    assert!(appended.had_existing);
    let again = apply_managed_block(Some(&appended.text), "x");
    assert!(!again.changed);
    let updated = apply_managed_block(Some(&appended.text), "y");
    assert_eq!(
        updated.text,
        format!("mine\n\n{BLOCK_BEGIN}\ny\n{BLOCK_END}\n")
    );
    let (_, _, up, consent) = plan_repo_setup(None, None);
    assert!(!up && !consent);
    let (_, _, _, consent) = plan_repo_setup(Some("*.pdf binary\n"), None);
    assert!(consent);
    assert_eq!(
        setup_paths("p.json"),
        (".gitattributes".into(), ".gitignore".into())
    );
    assert_eq!(setup_paths("r/p.json").0, "r/.gitattributes");
}

// [utest->req~git-90~1]
#[test]
fn sha_and_root_checks() {
    assert!(assert_sha(&"a".repeat(40)).is_ok());
    assert!(assert_sha(&"0".repeat(64)).is_ok());
    for bad in ["", "abc", &"A".repeat(40), &"a".repeat(41)] {
        assert!(assert_sha(bad).is_err(), "{bad}");
    }
    let s = Mutex::new(Session::default());
    let e = status(&s, "/somewhere").unwrap_err();
    assert!(e.contains("not a repository this session opened"), "{e}");
}

// ---- Against real repositories ----

fn sh(dir: &Path, args: &[&str]) -> String {
    let r = run_git(args, Some(dir), TIMEOUT, &[]);
    assert!(r.ok, "git {args:?}: {}", r.stderr);
    r.stdout
}

fn configure(d: &Path) {
    sh(d, &["config", "user.name", "Tester"]);
    sh(d, &["config", "user.email", "t@example.com"]);
    sh(d, &["config", "commit.gpgsign", "false"]);
}

fn put(d: &Path, rel: &str, text: &str) {
    let p = d.join(rel);
    fs::create_dir_all(p.parent().unwrap()).unwrap();
    fs::write(p, text).unwrap();
}

fn commit_all(d: &Path, msg: &str) {
    sh(d, &["add", "-A"]);
    sh(d, &["commit", "-q", "-m", msg]);
}

const META: &str = r#"{"papers":[{"id":"p1"}]}"#;

/// A repository holding `p.json` with one reviewer file, opened via `info`.
fn repo(name: &str) -> (PathBuf, Mutex<Session>) {
    let d = tmp(name);
    sh(&d, &["init", "-q", "-b", "main"]);
    configure(&d);
    put(&d, "p.json", META);
    put(&d, "annotations/p1/reviewer-1.json", r#"{"a":1}"#);
    commit_all(&d, "init");
    let s = Mutex::new(Session::default());
    info(&s, &d.join("p.json").display().to_string()).unwrap();
    (d, s)
}

fn root(d: &Path) -> String {
    d.display().to_string()
}

fn contents(meta: &str, files: &[(&str, &str)]) -> Contents {
    Contents {
        meta_text: meta.into(),
        files: files
            .iter()
            .map(|(r, t)| SaveFile {
                rel_path: (*r).into(),
                text: Some((*t).into()),
            })
            .collect(),
    }
}

// [utest->req~git-110~1]
// [utest->req~git-120~1]
// [utest->req~git-400~1]
#[test]
fn info_status_commit_and_detached_refusal() {
    let (d, s) = repo("git-basic");
    let i = info(&s, &d.join("p.json").display().to_string()).unwrap();
    assert_eq!(i["relPath"], "p.json");
    assert_eq!(i["branch"], "main");
    assert_eq!(i["hasHead"], true);
    assert_eq!(i["behind"], Value::Null);
    assert_eq!(i["annotationsDir"], "annotations");
    assert!(info(&s, &tmp("git-none").join("p.json").display().to_string()).is_none());

    put(&d, "notes.md", "n");
    put(&d, "p.json", r#"{"papers":[{"id":"p1"}],"title":"x"}"#);
    let st = status(&s, &root(&d)).unwrap();
    assert!(st["porcelain"].as_str().unwrap().contains("?? notes.md"));
    assert!(st["diff"].as_str().unwrap().contains("title"));

    assert!(!commit(&s, &root(&d), &[], "m", false).unwrap().ok);
    assert!(commit(&s, &root(&d), &["../x".into()], "m", false).is_err());
    let r = commit(&s, &root(&d), &["notes.md".into()], "add notes", false).unwrap();
    assert!(r.ok, "{}", r.stderr);
    assert_eq!(
        last_commit_message(&s, &root(&d)).unwrap().as_deref(),
        Some("add notes\n")
    );
    assert!(status(&s, &root(&d)).unwrap()["porcelain"]
        .as_str()
        .unwrap()
        .contains(" M p.json"));

    sh(&d, &["checkout", "-q", "--detach"]);
    let detached = info(&s, &d.join("p.json").display().to_string()).unwrap();
    assert_eq!(detached["branch"], Value::Null);
    assert_eq!(detached["hasHead"], true);
    let r = commit(&s, &root(&d), &["p.json".into()], "m", false).unwrap();
    assert!(r.stderr.contains("detached HEAD"), "{}", r.stderr);
}

// [utest->req~git-380~1]
#[test]
fn concurrent_revision_reading_preserves_every_file() {
    let d = tmp("git-concurrent-read");
    sh(&d, &["init", "-q", "-b", "main"]);
    configure(&d);
    let ids: Vec<Value> = (0..12).map(|i| json!({ "id": format!("p{i}") })).collect();
    let meta = json!({ "papers": ids }).to_string();
    put(&d, "p.json", &meta);
    for i in 0..12 {
        put(
            &d,
            &format!("annotations/p{i}/reviewer-1.json"),
            &format!(r#"{{"paper":{i}}}"#),
        );
    }
    commit_all(&d, "twelve papers");
    let s = Mutex::new(Session::default());
    info(&s, &d.join("p.json").display().to_string()).unwrap();

    let snap = head_content(&s, &root(&d), "p.json").unwrap().unwrap();
    assert_eq!(snap.text, meta);
    assert_eq!(snap.files.len(), 12);
    for i in 0..12 {
        let want_path = format!("p{i}/reviewer-1.json");
        let want_text = format!(r#"{{"paper":{i}}}"#);
        let found = snap
            .files
            .iter()
            .find(|f| f.rel_path == want_path)
            .unwrap_or_else(|| panic!("missing {want_path}"));
        assert_eq!(found.text, want_text);
    }
}

#[test]
fn head_content_and_log() {
    let (d, s) = repo("git-head");
    put(&d, "annotations/p9/reviewer-1.json", "{}");
    put(&d, "annotations/p1/notes.txt", "x");
    commit_all(&d, "sibling files");
    let snap = head_content(&s, &root(&d), "p.json").unwrap().unwrap();
    assert_eq!(snap.text, META);
    assert_eq!(
        snap.files,
        [FileText {
            rel_path: "p1/reviewer-1.json".into(),
            text: r#"{"a":1}"#.into()
        }]
    );
    assert!(head_content(&s, &root(&d), "missing.json")
        .unwrap()
        .is_none());

    let log = log_begin(&s, &root(&d), "p.json").unwrap();
    assert_eq!(log["commits"].as_array().unwrap().len(), 2);
    let first = log["commits"][1]["hash"].as_str().unwrap().to_string();
    let latest = log["commits"][0]["hash"].as_str().unwrap().to_string();
    assert_eq!(
        log_diff(&s, &root(&d), "p.json", &first).unwrap()["kind"],
        "initial"
    );
    assert_eq!(
        log_diff(&s, &root(&d), "p.json", &latest).unwrap()["kind"],
        "texts"
    );
    assert_eq!(
        log_diff(&s, &root(&d), "p.json", "main^").unwrap()["kind"],
        "error"
    );
}

fn clone_pair(name: &str) -> (PathBuf, PathBuf, Mutex<Session>) {
    let (origin, s) = repo(&format!("{name}-origin"));
    let base = tmp(name);
    let (a, b) = (base.join("a"), base.join("b"));
    for dest in [&a, &b] {
        let r = clone(&s, &root(&origin), &root(dest));
        assert_eq!(r["ok"], true, "{r}");
        configure(dest);
    }
    sh(&origin, &["config", "receive.denyCurrentBranch", "ignore"]);
    (a, b, s)
}

// [utest->req~git-220~1]
#[test]
fn pull_fast_forward_merge_and_conflict_elsewhere() {
    let (a, b, s) = clone_pair("git-pull");
    put(&b, "annotations/p1/reviewer-2.json", r#"{"b":1}"#);
    commit_all(&b, "b reads");
    assert!(push(&s, &root(&b)).unwrap().ok);
    assert_eq!(
        pull_begin(&s, &root(&a), "p.json").unwrap()["kind"],
        "fast-forwarded"
    );
    assert_eq!(
        pull_begin(&s, &root(&a), "p.json").unwrap()["kind"],
        "up-to-date"
    );

    put(&a, "annotations/p1/reviewer-1.json", r#"{"a":2}"#);
    commit_all(&a, "a edits");
    put(&b, "annotations/p1/reviewer-1.json", r#"{"a":3}"#);
    commit_all(&b, "b edits");
    assert!(push(&s, &root(&b)).unwrap().ok);
    let m = pull_begin(&s, &root(&a), "p.json").unwrap();
    assert_eq!(m["kind"], "merge", "{m}");
    assert_eq!(m["ours"]["files"][0]["text"], r#"{"a":2}"#);
    assert_eq!(m["theirs"]["files"][0]["text"], r#"{"a":3}"#);
    let done = pull_finish(
        &s,
        &root(&a),
        "p.json",
        &contents(META, &[("p1/reviewer-1.json", r#"{"a":4}"#)]),
    )
    .unwrap();
    assert!(done.ok, "{}", done.stderr);
    assert_eq!(sh(&a, &["log", "-1", "--format=%p"]).split(' ').count(), 2);

    put(&a, "notes.md", "a");
    commit_all(&a, "a notes");
    put(&b, "notes.md", "b");
    commit_all(&b, "b notes");
    let r = merge_begin(&s, &root(&b), "p.json", "origin/main").unwrap();
    assert_eq!(r["kind"], "up-to-date", "{r}");
    assert!(push(&s, &root(&a)).unwrap().ok);
    let r = pull_begin(&s, &root(&b), "p.json").unwrap();
    assert_eq!(r, json!({"kind":"conflict-elsewhere","paths":["notes.md"]}));
    assert!(!b.join(".git/MERGE_HEAD").exists());

    put(&b, "annotations/p1/new.json", "{}");
    assert_eq!(
        pull_begin(&s, &root(&b), "p.json").unwrap()["kind"],
        "dirty"
    );
    assert_eq!(
        merge_begin(&s, &root(&a), "p.json", "nope").unwrap()["kind"],
        "error"
    );
    assert!(merge_begin(&s, &root(&a), "p.json", "main^").is_err());
}

/// Two clones of a bare remote that share `p.json` with `papers` papers and one reviewer file each.
fn bare_pair(name: &str, papers: usize) -> (PathBuf, PathBuf, Mutex<Session>) {
    let base = tmp(name);
    sh(&base, &["init", "-q", "--bare", "-b", "main", "remote.git"]);
    let remote = root(&base.join("remote.git"));
    let (a, b) = (base.join("a"), base.join("b"));
    sh(&base, &["clone", "-q", &remote, "a"]);
    configure(&a);
    let ids: Vec<Value> = (0..papers)
        .map(|i| json!({ "id": format!("p{i}") }))
        .collect();
    put(&a, "p.json", &json!({ "papers": ids }).to_string());
    for i in 0..papers {
        put(
            &a,
            &format!("annotations/p{i}/reviewer-1.json"),
            r#"{"seed":true}"#,
        );
    }
    commit_all(&a, "seed");
    sh(&a, &["push", "-q", "-u", "origin", "main"]);
    let s = Mutex::new(Session::default());
    let r = clone(&s, &remote, &root(&b));
    assert_eq!(r["ok"], true, "{r}");
    configure(&b);
    for d in [&a, &b] {
        info(&s, &d.join("p.json").display().to_string()).unwrap();
    }
    (a, b, s)
}

fn assert_openable(d: &Path) {
    assert!(
        sh(d, &["status", "--porcelain"]).is_empty(),
        "{}",
        d.display()
    );
    let opened = project::read_project(&Mutex::new(Session::default()), &d.join("p.json")).unwrap();
    let raw: Value = serde_json::from_str(&opened.text).unwrap();
    let ids = project::paper_ids(&raw);
    assert!(ids.iter().all(|id| project::paper_id_ok(id)), "{ids:?}");
    assert_eq!(
        ids.iter().collect::<HashSet<_>>().len(),
        ids.len(),
        "{ids:?}"
    );
    assert!(!opened.files.is_empty());
    for f in &opened.files {
        let v: Value =
            serde_json::from_str(&f.text).unwrap_or_else(|e| panic!("{}: {e}", f.rel_path));
        assert!(v.is_object(), "{}", f.rel_path);
    }
}

/// What the renderer's merge does at its simplest: union of papers and files, ours wins a clash.
fn resolve_ours(m: &Value) -> Contents {
    let text = |side: &str| m[side]["text"].as_str().unwrap().to_string();
    let mut papers: Vec<Value> = vec![];
    for side in ["ours", "theirs"] {
        let raw: Value = serde_json::from_str(&text(side)).unwrap();
        for p in raw["papers"].as_array().unwrap() {
            if !papers.contains(p) {
                papers.push(p.clone());
            }
        }
    }
    let mut files: Vec<(String, String)> = vec![];
    for side in ["ours", "theirs"] {
        for f in m[side]["files"].as_array().unwrap() {
            let rel = f["relPath"].as_str().unwrap().to_string();
            if !files.iter().any(|(r, _)| *r == rel) {
                files.push((rel, f["text"].as_str().unwrap().to_string()));
            }
        }
    }
    let pairs: Vec<(&str, &str)> = files
        .iter()
        .map(|(r, t)| (r.as_str(), t.as_str()))
        .collect();
    contents(&json!({ "papers": papers }).to_string(), &pairs)
}

/// Previews, then pulls; returns the pull's kind.
fn sync(s: &Mutex<Session>, d: &Path) -> String {
    let preview = merge_preview(s, &root(d), "p.json", None).unwrap();
    let start = pull_begin(s, &root(d), "p.json").unwrap();
    let kind = start["kind"].as_str().unwrap().to_string();
    match kind.as_str() {
        "up-to-date" => assert_eq!(preview["kind"], "up-to-date", "{preview}"),
        "fast-forwarded" => assert_eq!(preview["fastForward"], true, "{preview}"),
        "merge" => {
            assert_eq!(preview["fastForward"], false, "{preview}");
            assert_eq!(preview["conflictsElsewhere"], json!([]), "{preview}");
            let done = pull_finish(s, &root(d), "p.json", &resolve_ours(&start)).unwrap();
            assert!(done.ok, "{}", done.stderr);
        }
        _ => panic!("{start}"),
    }
    assert_openable(d);
    kind
}

// [utest->req~git-570~1]
#[test]
fn generated_merges_between_clones_of_a_bare_remote_stay_openable() {
    let (a, b, s) = bare_pair("git-fuzz", 6);
    let mut seed: u64 = 0x005a_110e;
    let mut next = |n: u64| {
        seed = seed
            .wrapping_mul(6_364_136_223_846_793_005)
            .wrapping_add(1_442_695_040_888_963_407);
        (seed >> 33) % n
    };
    let mut kinds: HashSet<String> = HashSet::new();
    let mut saw_conflict = false;
    let rounds: u64 = std::env::var("SAILOR_FUZZ_ROUNDS")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(6);
    for round in 0..rounds {
        for (d, reviewer) in [(&a, 1), (&b, 2)] {
            for _ in 0..=next(3) {
                let file = if next(3) == 0 { 1 } else { reviewer };
                let p = next(6);
                put(
                    d,
                    &format!("annotations/p{p}/reviewer-{file}.json"),
                    &json!({ "round": round, "v": next(1000) }).to_string(),
                );
            }
            if next(4) == 0 {
                let mut raw: Value =
                    serde_json::from_str(&fs::read_to_string(d.join("p.json")).unwrap()).unwrap();
                let id = format!("n{round}r{reviewer}");
                raw["papers"]
                    .as_array_mut()
                    .unwrap()
                    .push(json!({ "id": id }));
                put(d, "p.json", &raw.to_string());
                put(
                    d,
                    &format!("annotations/{id}/reviewer-{reviewer}.json"),
                    "{}",
                );
            }
            if !sh(d, &["status", "--porcelain"]).is_empty() {
                commit_all(d, &format!("round {round}"));
            }
        }
        kinds.insert(sync(&s, &b));
        assert!(push(&s, &root(&b)).unwrap().ok);
        let preview = merge_preview(&s, &root(&a), "p.json", None).unwrap();
        saw_conflict |= preview["conflicts"]
            .as_array()
            .is_some_and(|c| !c.is_empty());
        kinds.insert(sync(&s, &a));
        assert!(push(&s, &root(&a)).unwrap().ok);
        kinds.insert(sync(&s, &b));
        assert_eq!(
            sh(&a, &["rev-parse", "HEAD"]),
            sh(&b, &["rev-parse", "HEAD"])
        );
    }
    assert!(
        kinds.contains("merge") && kinds.contains("fast-forwarded"),
        "{kinds:?}"
    );
    assert!(saw_conflict);
}

// [utest->req~git-550~1]
#[test]
fn preview_lists_incoming_papers_and_expected_conflicts() {
    let (a, b, s) = bare_pair("git-preview", 3);
    put(&b, "annotations/p1/reviewer-1.json", r#"{"b":1}"#);
    put(&b, "annotations/p2/reviewer-2.json", r#"{"b":2}"#);
    put(&b, "notes.md", "b");
    commit_all(&b, "b reads");
    assert!(push(&s, &root(&b)).unwrap().ok);
    let before = sh(&a, &["rev-parse", "HEAD"]);
    let p = merge_preview(&s, &root(&a), "p.json", None).unwrap();
    assert_eq!(p["kind"], "preview", "{p}");
    assert_eq!(p["ref"], "origin/main");
    assert_eq!(p["fastForward"], true);
    assert_eq!(
        p["files"],
        json!([
            "annotations/p1/reviewer-1.json",
            "annotations/p2/reviewer-2.json"
        ])
    );
    assert_eq!(p["papers"], json!(["p1", "p2"]));
    assert_eq!(sh(&a, &["rev-parse", "HEAD"]), before);

    put(&a, "annotations/p1/reviewer-1.json", r#"{"a":1}"#);
    put(&a, "notes.md", "a");
    commit_all(&a, "a reads");
    let p = merge_preview(&s, &root(&a), "p.json", Some("origin/main")).unwrap();
    assert_eq!(p["fastForward"], false, "{p}");
    assert_eq!(p["conflicts"], json!(["annotations/p1/reviewer-1.json"]));
    assert_eq!(p["conflictsElsewhere"], json!(["notes.md"]));
    assert!(!a.join(".git/MERGE_HEAD").exists());
    assert!(sh(&a, &["status", "--porcelain"]).is_empty());
    assert!(merge_preview(&s, &root(&a), "p.json", Some("--x")).is_err());
}

// [utest->req~git-560~1]
#[test]
fn preflight_refuses_locks_operations_in_progress_and_detached_head() {
    let (a, _b, s) = bare_pair("git-preflight", 1);
    let refusal = |v: Value| v["message"].as_str().unwrap_or_default().to_string();
    fs::write(a.join(".git/index.lock"), "").unwrap();
    assert!(refusal(pull_begin(&s, &root(&a), "p.json").unwrap()).contains("Another git program"));
    assert!(refusal(merge_preview(&s, &root(&a), "p.json", None).unwrap()).contains("index.lock"));
    fs::remove_file(a.join(".git/index.lock")).unwrap();
    for (marker, what) in [
        ("rebase-merge", "A rebase"),
        ("rebase-apply", "A rebase"),
        ("MERGE_HEAD", "A merge"),
        ("CHERRY_PICK_HEAD", "A cherry-pick"),
        ("REVERT_HEAD", "A revert"),
    ] {
        let p = a.join(".git").join(marker);
        if marker.starts_with("rebase") {
            fs::create_dir(&p).unwrap();
        } else {
            fs::write(&p, sh(&a, &["rev-parse", "HEAD"])).unwrap();
        }
        let m = refusal(merge_begin(&s, &root(&a), "p.json", "origin/main").unwrap());
        assert!(m.starts_with(what), "{m}");
        assert!(!undo_merge(&s, &root(&a), "p.json").unwrap().ok);
        if p.is_dir() {
            fs::remove_dir(&p).unwrap();
        } else {
            fs::remove_file(&p).unwrap();
        }
    }
    sh(&a, &["checkout", "-q", "--detach"]);
    assert!(refusal(pull_begin(&s, &root(&a), "p.json").unwrap()).contains("detached HEAD"));
    sh(&a, &["checkout", "-q", "main"]);
    put(&a, "annotations/p0/reviewer-1.json", "{}");
    assert_eq!(
        pull_begin(&s, &root(&a), "p.json").unwrap()["kind"],
        "dirty"
    );
    assert_eq!(
        merge_preview(&s, &root(&a), "p.json", None).unwrap()["kind"],
        "dirty"
    );
}

// [utest->req~git-540~1]
#[test]
fn undo_restores_the_backup_only_while_head_is_the_merge_result() {
    let (a, b, s) = bare_pair("git-undo", 2);
    let head = |d: &Path| sh(d, &["rev-parse", "HEAD"]).trim().to_string();
    let backups = |d: &Path| sh(d, &["for-each-ref", "--format=%(refname)", "refs/sailor/"]);
    let undo = |d: &Path| undo_merge(&s, &root(d), "p.json").unwrap();
    assert!(undo(&a).stderr.contains("no merge or pull to undo"));

    put(&b, "annotations/p0/reviewer-2.json", r#"{"b":1}"#);
    commit_all(&b, "b reads");
    assert!(push(&s, &root(&b)).unwrap().ok);
    let before = head(&a);
    assert_eq!(sync(&s, &a), "fast-forwarded");
    assert!(backups(&a).contains("refs/sailor/backup/"));
    let r = undo(&a);
    assert!(r.ok, "{}", r.stderr);
    assert_eq!(head(&a), before);
    assert_openable(&a);
    assert!(!undo(&a).ok);

    put(&a, "annotations/p1/reviewer-1.json", r#"{"a":1}"#);
    commit_all(&a, "a reads");
    assert_eq!(sync(&s, &a), "merge");
    let merged = head(&a);
    put(&a, "annotations/p1/reviewer-1.json", r#"{"a":2}"#);
    assert!(undo(&a).stderr.contains("clean working tree"));
    commit_all(&a, "after merge");
    assert!(undo(&a).stderr.contains("branch changed"));
    sh(&a, &["reset", "-q", "--hard", &merged]);
    let r = undo(&a);
    assert!(r.ok, "{}", r.stderr);
    assert_eq!(
        sh(&a, &["rev-list", "--count", "HEAD..origin/main"]).trim(),
        "1"
    );
    assert_openable(&a);

    let none = backups(&a);
    put(&a, "notes.md", "a");
    commit_all(&a, "a notes");
    put(&b, "notes.md", "b");
    commit_all(&b, "b notes");
    assert!(push(&s, &root(&b)).unwrap().ok);
    assert_eq!(
        pull_begin(&s, &root(&a), "p.json").unwrap()["kind"],
        "conflict-elsewhere"
    );
    assert_eq!(backups(&a), none);
}

// [utest->req~git-570~1]
#[test]
fn finish_refuses_a_merge_that_is_not_valid_json() {
    let (a, b, s) = bare_pair("git-badjson", 1);
    put(&a, "annotations/p0/reviewer-1.json", r#"{"a":1}"#);
    commit_all(&a, "a");
    put(&b, "annotations/p0/reviewer-1.json", r#"{"b":1}"#);
    commit_all(&b, "b");
    assert!(push(&s, &root(&b)).unwrap().ok);
    let m = pull_begin(&s, &root(&a), "p.json").unwrap();
    assert_eq!(m["kind"], "merge", "{m}");
    let meta = m["ours"]["text"].as_str().unwrap().to_string();
    let r = pull_finish(
        &s,
        &root(&a),
        "p.json",
        &contents(&meta, &[("p0/reviewer-1.json", "{oops")]),
    )
    .unwrap();
    assert!(r.stderr.contains("not valid JSON"), "{}", r.stderr);
    assert!(pull_abort(&s, &root(&a)).unwrap().ok);
    assert_openable(&a);
}

// [utest->req~git-440~1]
// [utest->req~git-450~1]
// [utest->req~git-460~1]
// [utest->req~git-480~1]
#[test]
fn stash_push_restore_drop() {
    let (d, s) = repo("git-stash");
    assert!(!stash_push(&s, &root(&d), "p.json", "").unwrap().ok);
    put(&d, "annotations/p1/reviewer-2.json", "{}");
    put(&d, "annotations/p9/reviewer-1.json", "{}");
    let r = stash_push(&s, &root(&d), "p.json", " note ").unwrap();
    assert!(r.ok, "{}", r.stderr);
    assert!(!d.join("annotations/p1/reviewer-2.json").exists());
    assert!(d.join("annotations/p9/reviewer-1.json").exists());
    let list = stash_list(&s, &root(&d)).unwrap();
    assert_eq!(list.len(), 1);
    assert_eq!(list[0].message, "sailor stash: note");
    let sha = list[0].sha.clone();

    put(&d, "annotations/p1/reviewer-1.json", r#"{"dirty":1}"#);
    assert_eq!(
        stash_restore(&s, &root(&d), "p.json", &sha).unwrap()["kind"],
        "dirty"
    );
    sh(&d, &["checkout", "--", "."]);
    fs::remove_file(d.join("annotations/p9/reviewer-1.json")).unwrap();
    assert_eq!(
        stash_restore(&s, &root(&d), "p.json", &sha).unwrap()["kind"],
        "restored"
    );
    assert!(d.join("annotations/p1/reviewer-2.json").exists());
    assert_eq!(
        stash_restore(&s, &root(&d), "p.json", &sha).unwrap()["kind"],
        "gone"
    );

    // All-or-nothing rollback on conflict: tracked edit + untracked file both rolled back, stash kept.
    put(&d, "annotations/p1/reviewer-1.json", r#"{"a":"stashed"}"#);
    assert!(
        stash_push(&s, &root(&d), "p.json", "conflict-wip")
            .unwrap()
            .ok
    );
    let conflict_sha = stash_list(&s, &root(&d)).unwrap()[0].sha.clone();
    put(&d, "annotations/p1/reviewer-1.json", r#"{"a":"teammate"}"#);
    commit_all(&d, "teammate edit");
    assert_eq!(
        stash_restore(&s, &root(&d), "p.json", &conflict_sha).unwrap()["kind"],
        "conflict"
    );
    assert_eq!(
        fs::read_to_string(d.join("annotations/p1/reviewer-1.json")).unwrap(),
        r#"{"a":"teammate"}"#
    );
    assert!(!d.join("annotations/p1/reviewer-2.json").exists());
    assert!(sh(&d, &["status", "--porcelain=v1", "-uall"]).is_empty());
    assert_eq!(stash_list(&s, &root(&d)).unwrap()[0].sha, conflict_sha);

    // Restoring a conflicting stash onto a new branch succeeds and drops the stash.
    let br = stash_branch(&s, &root(&d), "p.json", &conflict_sha, "restored-stash").unwrap();
    assert!(br.ok, "{}", br.stderr);
    assert_eq!(
        sh(&d, &["branch", "--show-current"]).trim(),
        "restored-stash"
    );
    assert_eq!(
        fs::read_to_string(d.join("annotations/p1/reviewer-1.json")).unwrap(),
        r#"{"a":"stashed"}"#
    );
    assert!(stash_list(&s, &root(&d)).unwrap().is_empty());
    sh(&d, &["checkout", "--", "."]);
    fs::remove_file(d.join("annotations/p1/reviewer-2.json")).unwrap();
    sh(&d, &["checkout", "-q", "main"]);

    // Identify stashes by commit sha even after another stash is pushed on top.
    put(&d, "annotations/p1/reviewer-1.json", r#"{"a":"first"}"#);
    assert!(stash_push(&s, &root(&d), "p.json", "first").unwrap().ok);
    let first_sha = stash_list(&s, &root(&d)).unwrap()[0].sha.clone();
    put(&d, "p.json", r#"{"papers":[{"id":"p1"}],"title":"second"}"#);
    assert!(stash_push(&s, &root(&d), "p.json", "second").unwrap().ok);
    let second_sha = stash_list(&s, &root(&d)).unwrap()[0].sha.clone();
    assert_ne!(first_sha, second_sha);
    assert_eq!(
        stash_restore(&s, &root(&d), "p.json", &second_sha).unwrap()["kind"],
        "restored"
    );
    sh(&d, &["checkout", "--", "."]);
    assert_eq!(
        stash_restore(&s, &root(&d), "p.json", &first_sha).unwrap()["kind"],
        "restored"
    );
    assert_eq!(
        fs::read_to_string(d.join("annotations/p1/reviewer-1.json")).unwrap(),
        r#"{"a":"first"}"#
    );

    stash_push(&s, &root(&d), "p.json", "").unwrap();
    let sha = stash_list(&s, &root(&d)).unwrap()[0].sha.clone();
    assert_eq!(
        stash_list(&s, &root(&d)).unwrap()[0].message,
        "sailor stash: stashed from SaiLoR"
    );
    assert!(stash_drop(&s, &root(&d), &sha).unwrap().ok);
    assert!(!stash_drop(&s, &root(&d), &sha).unwrap().ok);
    assert!(stash_drop(&s, &root(&d), "HEAD").is_err());
}

// [utest->req~git-350~1]
#[test]
fn branch_switch_begin_abort_finish() {
    let (d, s) = repo("git-switch");
    sh(&d, &["branch", "side"]);
    let names: Vec<String> = branches(&s, &root(&d))
        .unwrap()
        .iter()
        .map(|b| b["name"].as_str().unwrap().to_string())
        .collect();
    assert_eq!(names, ["main", "side"]);
    assert_eq!(
        branch_switch_begin(&s, &root(&d), "p.json", "side").unwrap()["kind"],
        "no-changes"
    );

    put(&d, "notes.md", "x");
    assert_eq!(
        branch_switch_begin(&s, &root(&d), "p.json", "side").unwrap(),
        json!({"kind":"other-files-dirty","paths":["notes.md"]})
    );
    fs::remove_file(d.join("notes.md")).unwrap();

    put(&d, "annotations/p1/reviewer-1.json", r#"{"a":5}"#);
    let m = branch_switch_begin(&s, &root(&d), "p.json", "side").unwrap();
    assert_eq!(m["kind"], "merge", "{m}");
    assert_eq!(m["sourceBranch"], "main");
    assert_eq!(m["ours"]["files"][0]["text"], r#"{"a":5}"#);
    assert_eq!(sh(&d, &["symbolic-ref", "--short", "HEAD"]).trim(), "side");

    let r = branch_switch_abort(&s, &root(&d), "main").unwrap();
    assert!(r.ok, "{}", r.stderr);
    assert_eq!(
        fs::read_to_string(d.join("annotations/p1/reviewer-1.json")).unwrap(),
        r#"{"a":5}"#
    );

    branch_switch_begin(&s, &root(&d), "p.json", "side").unwrap();
    let r = branch_switch_finish(
        &s,
        &root(&d),
        "p.json",
        &contents(META, &[("p1/reviewer-1.json", r#"{"a":6}"#)]),
    )
    .unwrap();
    assert!(r.ok, "{}", r.stderr);
    assert!(stash_list(&s, &root(&d)).unwrap().is_empty());
    assert_eq!(
        fs::read_to_string(d.join("annotations/p1/reviewer-1.json")).unwrap(),
        r#"{"a":6}"#
    );
    assert!(checkout(&s, &root(&d), "--force").is_err());
    assert!(branch_delete(&s, &root(&d), "--force").is_err());
}

#[test]
fn commit_partial_restores_working_and_write_working() {
    let (d, s) = repo("git-partial");
    put(&d, "annotations/p9/reviewer-1.json", "{}");
    let r = commit_partial(
        &s,
        &root(&d),
        "p.json",
        &contents(META, &[("p1/reviewer-1.json", r#"{"a":"committed"}"#)]),
        &contents(META, &[("p1/reviewer-1.json", r#"{"a":"working"}"#)]),
        &[],
        "partial",
        false,
    )
    .unwrap();
    assert!(r.ok, "{}", r.stderr);
    assert_eq!(
        sh(&d, &["show", "HEAD:annotations/p1/reviewer-1.json"]),
        r#"{"a":"committed"}"#
    );
    assert_eq!(
        fs::read_to_string(d.join("annotations/p1/reviewer-1.json")).unwrap(),
        r#"{"a":"working"}"#
    );
    assert!(sh(&d, &["status", "--porcelain"]).contains("?? annotations/p9/"));

    let r = write_working(
        &s,
        &root(&d),
        "p.json",
        &contents(META, &[("p1/reviewer-1.json", "{}")]),
    )
    .unwrap();
    assert!(r.ok);
    assert_eq!(
        fs::read_to_string(d.join("annotations/p1/reviewer-1.json")).unwrap(),
        "{}"
    );
    assert!(working_content(&s, &root(&d), "p.json").unwrap().is_some());
}

#[test]
fn repo_setup_and_annotation_authors() {
    let (d, s) = repo("git-setup");
    let st = repo_setup_status(&s, &root(&d), "p.json").unwrap();
    assert_eq!(st["upToDate"], false);
    assert_eq!(st["needsConsent"], false);
    let r = apply_repo_setup(&s, &root(&d), "p.json").unwrap();
    assert!(r.ok, "{}", r.stderr);
    assert_eq!(sh(&d, &["log", "-1", "--format=%an"]).trim(), "SaiLoR");
    assert_eq!(
        repo_setup_status(&s, &root(&d), "p.json").unwrap()["upToDate"],
        true
    );
    assert!(apply_repo_setup(&s, &root(&d), "p.json").unwrap().ok);

    let a = annotation_authors(&s, &root(&d), "p.json").unwrap();
    assert_eq!(a["me"], json!({"name":"Tester","email":"t@example.com"}));
    assert_eq!(a["files"]["p1/reviewer-1.json"]["name"], "Tester");
    assert_eq!(background_fetch(&s, &root(&d)).unwrap()["refused"], false);
    sh(&d, &["config", "core.sshCommand", "evil"]);
    assert_eq!(background_fetch(&s, &root(&d)).unwrap()["refused"], true);
}

// [utest->req~git-425~1]
#[test]
fn background_fetch_policy_refuses_risky_local_config() {
    let (d, s) = repo("git-fetch-policy");
    sh(&d, &["config", "core.autocrlf", "false"]);
    sh(&d, &["config", "credential.useHttpPath", "true"]);
    assert_eq!(background_fetch(&s, &root(&d)).unwrap()["refused"], false);

    for (key, value) in [
        ("core.sshCommand", "sh -c \"touch pwned\""),
        ("core.gitProxy", "evil-proxy"),
        ("core.askPass", "evil-askpass"),
        ("credential.helper", "!evil"),
        ("credential.https://example.org.helper", "!evil"),
        ("remote.origin.uploadpack", "sh -c evil"),
        ("remote.Origin.receivepack", "sh -c evil"),
        ("include.path", "/tmp/more-config"),
        ("includeIf.gitdir:/tmp/.path", "/tmp/more-config"),
    ] {
        sh(&d, &["config", key, value]);
        assert_eq!(
            background_fetch(&s, &root(&d)).unwrap()["refused"],
            true,
            "{key}"
        );
        sh(&d, &["config", "--local", "--unset", key]);
        assert_eq!(
            background_fetch(&s, &root(&d)).unwrap()["refused"],
            false,
            "after unset {key}"
        );
    }
}

#[test]
fn discard_file_rules() {
    let (d, s) = repo("git-discard");
    put(&d, "notes.md", "a");
    commit_all(&d, "notes");
    put(&d, "notes.md", "changed");
    put(&d, "exports/a/b.txt", "x");
    put(&d, "scratch.txt", "x");
    let run = |rel: &str| discard_file(&s, &root(&d), rel, "p.json").unwrap();
    assert!(run("notes.md").ok);
    assert_eq!(fs::read_to_string(d.join("notes.md")).unwrap(), "a");
    assert!(run("exports/").ok);
    assert!(!d.join("exports").exists());
    assert!(run("scratch.txt").ok);
    assert!(!d.join("scratch.txt").exists());
    assert!(run("clean.md").ok);
    put(&d, "annotations/p1/reviewer-1.json", "{}");
    assert!(run("annotations/p1/reviewer-1.json")
        .stderr
        .contains("own file"));
    assert!(run("p.json").stderr.contains("own file"));
    assert!(run("../x").stderr.contains("traversal"));
}

// [utest->req~git-90~1]
#[cfg(unix)]
#[test]
fn inside_root_follows_links() {
    let (d, _) = repo("git-inside");
    let outside = tmp("git-inside-out");
    std::os::unix::fs::symlink(&outside, d.join("link")).unwrap();
    assert!(assert_inside_root(&d, &d.join("a.json")).is_ok());
    let e = assert_inside_root(&d, &d.join("link/a.json")).unwrap_err();
    assert!(e.contains("outside the repository"), "{e}");
    assert!(assert_inside_root(&d, &d.join("nope/a.json"))
        .unwrap_err()
        .contains("does not exist"));
}
