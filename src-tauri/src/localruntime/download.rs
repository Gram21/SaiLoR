//! Verified, resumable HTTP downloads with per-hop host allowlisting.

use super::catalog::digits;
use crate::authz::err;
use crate::net::{self, Flight, RedirectError};
use reqwest::{Client, Response};
use serde::Serialize;
use serde_json::Value;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use url::Url;

const STALL: Duration = Duration::from_secs(60);
pub(super) const CANCELLED: &str =
    "Download cancelled or stalled; the partial file is kept for resuming.";

#[derive(Clone, Copy)]
pub(super) enum Host {
    Github,
    HuggingFace,
}

pub(super) type Allow = fn(&str) -> bool;
pub(super) type Emit<'a> = &'a (dyn Fn(Progress) + Send + Sync);

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(super) struct Progress {
    pub(super) id: String,
    pub(super) kind: &'static str,
    pub(super) completed: u64,
    pub(super) total: u64,
    pub(super) phase: &'static str,
}

// [impl->req~llm-701~1]
/// Where a download restarts, given the bytes already on disk. `0` = start over.
pub(super) fn resume_offset(partial: u64, total: u64) -> u64 {
    if partial > 0 && partial <= total {
        partial
    } else {
        0
    }
}

// [impl->req~llm-701~1]
/// True if a `Content-Range` header confirms the response begins at `start`.
pub(super) fn content_range_starts_at(header: Option<&str>, start: u64) -> bool {
    let Some(rest) = header.and_then(|h| h.strip_prefix("bytes ")) else {
        return false;
    };
    let Some((first, rest)) = rest.split_once('-') else {
        return false;
    };
    let Some((last, total)) = rest.split_once('/') else {
        return false;
    };
    digits(first) && digits(last) && (digits(total) || total == "*") && first.parse() == Ok(start)
}

// [impl->req~llm-701~1]
/// Every hop of a download (first request and each redirect) must pass this. https only.
pub(super) fn allowed_download_url(kind: Host, raw: &str) -> bool {
    let Ok(u) = Url::parse(raw) else {
        return false;
    };
    if u.scheme() != "https" || !u.username().is_empty() || u.password().is_some() {
        return false;
    }
    if u.port().is_some_and(|p| p != 443) {
        return false;
    }
    let h = u.host_str().unwrap_or("").to_ascii_lowercase();
    let under = |d: &str| h == d || h.ends_with(&format!(".{d}"));
    match kind {
        Host::Github => {
            h == "github.com" || h == "api.github.com" || under("githubusercontent.com")
        }
        Host::HuggingFace => under("huggingface.co") || under("hf.co"),
    }
}

pub(super) fn github(u: &str) -> bool {
    allowed_download_url(Host::Github, u)
}

pub(super) fn huggingface(u: &str) -> bool {
    allowed_download_url(Host::HuggingFace, u)
}

fn host_of(u: &Url) -> String {
    let h = u.host_str().unwrap_or("");
    u.port().map_or(h.to_string(), |p| format!("{h}:{p}"))
}

/// GET with manual redirects so every hop is host-checked.
async fn get(
    client: &Client,
    allow: Allow,
    url: &str,
    headers: &[(&str, String)],
) -> Result<Response, String> {
    let mut cur = Url::parse(url).map_err(|_| "Invalid URL")?.to_string();
    let mut all_headers: Vec<(&str, &str)> = Vec::with_capacity(headers.len() + 1);
    all_headers.push(("user-agent", "SaiLoR"));
    for (k, v) in headers {
        all_headers.push((*k, v.as_str()));
    }
    net::send_with_checked_redirects(client, &mut cur, &all_headers, 5, |u| {
        let res = if allow(u) {
            Ok(())
        } else {
            let host = Url::parse(u)
                .map(|parsed| host_of(&parsed))
                .unwrap_or_default();
            Err(format!("Refusing to download from {host}."))
        };
        std::future::ready(res)
    })
    .await
    .map_err(|e| match e {
        RedirectError::Check(msg) => msg,
        RedirectError::Request(err) => crate::webfetch::cause(&err),
        RedirectError::TooMany(_) => "Too many redirects.".into(),
        RedirectError::InvalidLocation(_) => "Invalid URL".into(),
    })
}

pub(super) async fn get_json(client: &Client, allow: Allow, url: &str) -> Result<Value, String> {
    let host = Url::parse(url).map(|u| host_of(&u)).unwrap_or_default();
    let fetch = async {
        let res = get(client, allow, url, &[("accept", "application/json".into())]).await?;
        if !res.status().is_success() {
            return Err(format!("{host} answered {}.", res.status().as_u16()));
        }
        let (bytes, capped) = crate::webfetch::read_capped(res, 8 * 1024 * 1024)
            .await
            .map_err(|e| crate::webfetch::cause(&e))?;
        if capped {
            return Err(format!("{host} answered with too much data."));
        }
        serde_json::from_slice::<Value>(&bytes).map_err(err)
    };
    tokio::time::timeout(Duration::from_secs(20), fetch)
        .await
        .unwrap_or_else(|_| Err(format!("{host} did not answer in time.")))
}

async fn sha256_of(file: &Path) -> Result<String, String> {
    let file = file.to_path_buf();
    crate::proc::blocking(move || crate::paths::sha256_file(&file).map_err(err)).await
}

pub(super) struct Download<'a> {
    pub(super) id: &'a str,
    pub(super) kind: &'static str,
    pub(super) allow: Allow,
    pub(super) url: &'a str,
    pub(super) partial: PathBuf,
    pub(super) size: u64,
    pub(super) sha256: &'a str,
}

// [impl->req~llm-701~1]
/// Download `url` to `partial` (resuming a previous partial), then verify its SHA-256.
/// `local_cancel(id)` or 60 s without data stop it and keep the partial.
pub(super) async fn download_verified(
    client: &Client,
    d: Download<'_>,
    emit: Emit<'_>,
) -> Result<(), String> {
    let flight = Flight::new(&format!("local:{}", d.id));
    let stopped = |_| CANCELLED.to_string();
    let progress = |completed, phase| {
        emit(Progress {
            id: d.id.into(),
            kind: d.kind,
            completed,
            total: d.size,
            phase,
        })
    };
    if let Some(dir) = d.partial.parent() {
        std::fs::create_dir_all(dir).map_err(err)?;
    }
    let have = std::fs::metadata(&d.partial).map_or(0, |m| m.len());
    let mut offset = resume_offset(have, d.size);
    if offset < d.size {
        let range = if offset > 0 {
            vec![("range", format!("bytes={offset}-"))]
        } else {
            vec![]
        };
        let mut res = flight
            .run(STALL, get(client, d.allow, d.url, &range))
            .await
            .map_err(stopped)??;
        let status = res.status().as_u16();
        let content_range = res
            .headers()
            .get("content-range")
            .and_then(|v| v.to_str().ok());
        if !(status == 206 && content_range_starts_at(content_range, offset)) {
            if status != 200 {
                return Err(format!("Download failed ({status})."));
            }
            offset = 0;
        }
        let mut opts = std::fs::OpenOptions::new();
        if offset > 0 {
            opts.append(true);
        } else {
            opts.write(true).truncate(true);
        }
        let mut out = opts.create(true).open(&d.partial).map_err(err)?;
        let mut done = offset;
        let mut last: Option<Instant> = None;
        while let Some(chunk) = flight
            .run(STALL, res.chunk())
            .await
            .map_err(stopped)?
            .map_err(|e| crate::webfetch::cause(&e))?
        {
            out.write_all(&chunk).map_err(err)?;
            done += chunk.len() as u64;
            if last.is_none_or(|t| t.elapsed() > Duration::from_millis(250)) {
                last = Some(Instant::now());
                progress(done, "download");
            }
        }
        out.flush().map_err(err)?;
        progress(done, "download");
    }
    progress(d.size, "verify");
    let size = std::fs::metadata(&d.partial).map_err(err)?.len();
    if size != d.size || sha256_of(&d.partial).await? != d.sha256 {
        let _ = std::fs::remove_file(&d.partial);
        return Err(
            "Downloaded file does not match its published SHA-256; it was discarded.".into(),
        );
    }
    Ok(())
}
