//! Model catalog (mirror of src/llm/localCatalog.ts) and pure asset/version helpers.

use serde::Deserialize;
use serde_json::Value;

pub(super) struct Entry {
    pub(super) id: &'static str,
    pub(super) hf_repo: &'static str,
    pub(super) hf_file: &'static str,
    pub(super) context_tokens: u32,
    pub(super) license: &'static str,
    /// Set for `status: 'planned'` entries: why they cannot be downloaded or run yet.
    pub(super) planned: Option<&'static str>,
}

pub(super) const COMMUNITY: &str = "Community GGUF uses the 'ggmlc' architecture, which llama.cpp cannot load (tested on master 4ebdf2c); needs a ggml-org conversion.";
pub(super) const CLEF: &str = "Needs a llama.cpp build with Clef support (not merged yet).";

const fn entry(
    id: &'static str,
    hf_repo: &'static str,
    hf_file: &'static str,
    context_tokens: u32,
    planned: Option<&'static str>,
) -> Entry {
    Entry {
        id,
        hf_repo,
        hf_file,
        context_tokens,
        license: "Apache-2.0",
        planned,
    }
}

pub(super) const CATALOG: [Entry; 5] = [
    entry(
        "laya-en-q8",
        "ggml-org/Laya-GGUF",
        "Laya-Q8_0.gguf",
        2048,
        None,
    ),
    entry(
        "laya-multilingual-q8",
        "mys/laya-multilingual-GGUF",
        "laya_multilingual_q8_0.gguf",
        2048,
        Some(COMMUNITY),
    ),
    entry(
        "laya-typed-decisions-q8",
        "mys/laya-typed-decisions-GGUF",
        "laya_typed_decisions_q8_0.gguf",
        2048,
        Some(COMMUNITY),
    ),
    entry(
        "clef-flash",
        "bartowski/Cloudflare_clef-flash-GGUF",
        "",
        0,
        Some(CLEF),
    ),
    entry("clef", "bartowski/Cloudflare_clef-GGUF", "", 0, Some(CLEF)),
];

pub(super) fn find_entry(id: &str) -> Option<&'static Entry> {
    CATALOG.iter().find(|e| e.id == id)
}

pub(super) fn id_of(id: &str) -> Result<&'static str, String> {
    find_entry(id)
        .map(|e| e.id)
        .ok_or_else(|| "Unknown local model.".into())
}

pub(super) fn require_available(id: &str) -> Result<&'static Entry, String> {
    let e = find_entry(id).ok_or("Unknown local model.")?;
    match e.planned {
        Some(reason) => Err(reason.into()),
        None => Ok(e),
    }
}

#[derive(Deserialize, Clone, Debug)]
pub(super) struct GhAsset {
    pub(super) name: String,
    #[serde(default)]
    pub(super) size: u64,
    #[serde(default)]
    pub(super) digest: Option<String>,
    #[serde(default)]
    pub(super) browser_download_url: String,
}

/// Release tags are `b<build number>`; anything else must never reach a path or URL.
pub(super) fn is_release_tag(t: &str) -> bool {
    t.strip_prefix('b')
        .is_some_and(|n| (1..=7).contains(&n.len()) && n.bytes().all(|b| b.is_ascii_digit()))
}

fn is_hex(s: &str, len: usize) -> bool {
    s.len() == len && s.bytes().all(|b| b.is_ascii_hexdigit())
}

// [impl->req~llm-701~1]
/// GitHub's `digest` field is `sha256:<hex>`; anything else is treated as missing.
pub(super) fn parse_digest(d: Option<&str>) -> Option<String> {
    let d = d?;
    let (scheme, hex) = d.split_at_checked(7)?;
    (scheme.eq_ignore_ascii_case("sha256:") && is_hex(hex, 64)).then(|| hex.to_ascii_lowercase())
}

// [impl->req~llm-701~1]
/// The `lfs.oid` of a Hugging Face tree entry is the file's SHA-256: (size, sha256).
pub(super) fn parse_hf_file(tree: &Value, file: &str) -> Option<(u64, String)> {
    let e = tree
        .as_array()?
        .iter()
        .find(|x| x["type"] == "file" && x["path"] == file)?;
    let sha = e["lfs"]["oid"].as_str().filter(|s| is_hex(s, 64))?;
    let size = e["lfs"]["size"].as_u64().or(e["size"].as_u64())?;
    Some((size, sha.to_ascii_lowercase()))
}

/// The release asset for this machine and the backend it brings. Windows prefers Vulkan over
/// CUDA (CUDA builds need a separate cudart bundle). Falls back to the CPU build.
pub(super) fn select_asset<'a>(
    assets: &'a [GhAsset],
    tag: &str,
    platform: &str,
    arch: &str,
    backend: &str,
) -> Option<(&'a GhAsset, &'static str)> {
    let a = match arch {
        "arm64" | "x64" => arch,
        _ => return None,
    };
    let gpu = backend == "vulkan" || backend == "cuda";
    let keys: Vec<(String, &'static str)> = match platform {
        "darwin" => vec![(format!("macos-{a}.tar.gz"), "metal")],
        "win32" => [
            gpu.then(|| (format!("win-vulkan-{a}.zip"), "vulkan")),
            Some((format!("win-cpu-{a}.zip"), "cpu")),
        ]
        .into_iter()
        .flatten()
        .collect(),
        "linux" => [
            gpu.then(|| (format!("ubuntu-vulkan-{a}.tar.gz"), "vulkan")),
            Some((format!("ubuntu-{a}.tar.gz"), "cpu")),
        ]
        .into_iter()
        .flatten()
        .collect(),
        _ => return None,
    };
    keys.into_iter().find_map(|(key, b)| {
        let name = format!("llama-{tag}-bin-{key}");
        assets.iter().find(|x| x.name == name).map(|x| (x, b))
    })
}

pub(super) fn digits(s: &str) -> bool {
    !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit())
}

/// `llama-server --version` prints e.g. `version: 0.5.0-dev (build 11349, commit fb4b2737a)`.
pub(super) fn parse_version(out: &str) -> Option<String> {
    for (i, _) in out.match_indices("(build ") {
        let n: String = out[i + 7..]
            .chars()
            .take_while(char::is_ascii_digit)
            .collect();
        if !n.is_empty() {
            if n != "0" {
                return Some(format!("b{n}"));
            }
            break;
        }
    }
    out.match_indices("version:").find_map(|(i, _)| {
        let v: String = out[i + 8..]
            .trim_start()
            .chars()
            .take_while(|c| !c.is_whitespace())
            .collect();
        (!v.is_empty()).then_some(v)
    })
}
