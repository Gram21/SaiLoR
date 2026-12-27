//! Shared HTTP plumbing for the AI channels: the rustls client setup, shared
//! client presets, redirect checking, local-host helpers, and the abort registry
//! (`inFlight` / `pulls` in electron/main.ts and electron/ollama.ts).

use crate::authz::lock;
use std::collections::HashMap;
use std::future::Future;
use std::net::{IpAddr, Ipv6Addr};
use std::sync::{Arc, LazyLock, Mutex};
use std::time::Duration;
use tokio::sync::Notify;
use url::{Host, Url};

/// A client builder with the ring TLS provider installed. No cookies, no decompression.
pub(crate) fn builder() -> reqwest::ClientBuilder {
    let _ = rustls::crypto::ring::default_provider().install_default();
    reqwest::Client::builder()
}

/// Redirects refused: the LLM and local-server calls must not leave the checked origin.
pub(crate) static NO_REDIRECT: LazyLock<reqwest::Client> = LazyLock::new(|| {
    builder()
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .expect("http client")
});

/// Registry manifests may redirect to a CDN; this is the one client that follows.
pub(crate) static FOLLOW: LazyLock<reqwest::Client> =
    LazyLock::new(|| builder().build().expect("http client"));

/// Loopback calls to llama-server: no proxy may see the per-session key, no redirects.
pub(crate) static LOOPBACK: LazyLock<reqwest::Client> = LazyLock::new(|| {
    builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .expect("http client")
});

/// True if `ip` is in `fe80::/10` (IPv6 link-local).
pub(crate) fn is_ipv6_link_local(ip: Ipv6Addr) -> bool {
    (ip.segments()[0] & 0xffc0) == 0xfe80
}

/// True if `u` names a local or private host (blocked hostname or non-public IP).
pub(crate) fn is_local_url(u: &Url) -> bool {
    match u.host() {
        Some(Host::Domain(d)) => crate::webfetch::is_blocked_hostname(d),
        Some(Host::Ipv4(v4)) => crate::webfetch::is_blocked_ip(IpAddr::V4(v4)),
        Some(Host::Ipv6(v6)) => crate::webfetch::is_blocked_ip(IpAddr::V6(v6)),
        None => false,
    }
}

pub(crate) enum RedirectError {
    Check(String),
    Request(reqwest::Error),
    TooMany(u16),
    InvalidLocation(u16),
}

/// GET with manual redirect following so every hop passes `check`.
/// Updates `url` in place on each redirect so callers see the final (or failing) URL.
pub(crate) async fn send_with_checked_redirects<C, F>(
    client: &reqwest::Client,
    url: &mut String,
    headers: &[(&str, &str)],
    max_redirects: usize,
    check: C,
) -> Result<reqwest::Response, RedirectError>
where
    C: Fn(&str) -> F,
    F: Future<Output = Result<(), String>>,
{
    for redirects in 0.. {
        check(url).await.map_err(RedirectError::Check)?;
        let mut req = client.get(url.as_str());
        for (k, v) in headers {
            req = req.header(*k, *v);
        }
        let res = req.send().await.map_err(RedirectError::Request)?;
        let status = res.status().as_u16();
        let location = res
            .headers()
            .get("location")
            .and_then(|v| v.to_str().ok())
            .map(str::to_owned);
        if let (true, Some(loc)) = (res.status().is_redirection(), location) {
            if redirects >= max_redirects {
                return Err(RedirectError::TooMany(status));
            }
            let next = Url::parse(url)
                .and_then(|base| base.join(&loc))
                .map_err(|_| RedirectError::InvalidLocation(status))?;
            *url = next.to_string();
            continue;
        }
        return Ok(res);
    }
    unreachable!()
}

static IN_FLIGHT: LazyLock<Mutex<HashMap<String, Arc<Notify>>>> = LazyLock::new(Default::default);

fn table() -> std::sync::MutexGuard<'static, HashMap<String, Arc<Notify>>> {
    lock(&IN_FLIGHT)
}

/// One abortable request, registered under `id` until dropped.
pub(crate) struct Flight {
    id: String,
    signal: Arc<Notify>,
}

impl Flight {
    pub(crate) fn new(id: &str) -> Self {
        let signal = Arc::new(Notify::new());
        table().insert(id.to_string(), signal.clone());
        Self {
            id: id.to_string(),
            signal,
        }
    }

    /// Run `fut` until it ends, `abort(id)` is called, or `limit` passes.
    pub(crate) async fn run<F: Future>(&self, limit: Duration, fut: F) -> Result<F::Output, Stop> {
        tokio::select! {
            r = fut => Ok(r),
            _ = self.signal.notified() => Err(Stop::Aborted),
            _ = tokio::time::sleep(limit) => Err(Stop::TimedOut),
        }
    }
}

impl Drop for Flight {
    fn drop(&mut self) {
        let mut t = table();
        if t.get(&self.id)
            .is_some_and(|s| Arc::ptr_eq(s, &self.signal))
        {
            t.remove(&self.id);
        }
    }
}

#[derive(Debug, PartialEq)]
pub(crate) enum Stop {
    Aborted,
    TimedOut,
}

impl Stop {
    pub(crate) fn message(self) -> &'static str {
        match self {
            Self::Aborted => "This operation was aborted",
            Self::TimedOut => "Request timed out.",
        }
    }
}

/// `inFlight.get(requestId)?.abort()`. A permit is stored, so an abort that wins the race still counts.
pub(crate) fn abort(id: &str) {
    if let Some(s) = table().get(id) {
        s.notify_one();
    }
}

#[cfg(test)]
pub(crate) mod mock {
    //! A one-thread HTTP/1.1 server for tests: `routes` maps "METHOD /path" to a raw response.
    use std::io::{BufRead, BufReader, Read, Write};
    use std::net::TcpListener;
    use std::sync::{Arc, Mutex};

    pub struct Server {
        pub origin: String,
        pub seen: Arc<Mutex<Vec<String>>>,
    }

    pub fn response(status: u16, ctype: &str, body: &str) -> String {
        format!(
            "HTTP/1.1 {status} X\r\ncontent-type: {ctype}\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
            body.len()
        )
    }

    pub fn serve(routes: Vec<(&str, String)>) -> Server {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let origin = format!("http://{}", listener.local_addr().unwrap());
        let routes: Vec<(String, String)> = routes
            .into_iter()
            .map(|(k, v)| (k.to_string(), v))
            .collect();
        let seen = Arc::new(Mutex::new(Vec::new()));
        let log = seen.clone();
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let Ok(mut stream) = stream else { break };
                let mut reader = BufReader::new(stream.try_clone().unwrap());
                let mut line = String::new();
                if reader.read_line(&mut line).is_err() {
                    continue;
                }
                let mut len = 0;
                loop {
                    let mut h = String::new();
                    if reader.read_line(&mut h).unwrap_or(0) == 0 || h == "\r\n" {
                        break;
                    }
                    if let Some(v) = h.to_ascii_lowercase().strip_prefix("content-length:") {
                        len = v.trim().parse().unwrap_or(0);
                    }
                }
                let mut body = vec![0; len];
                let _ = reader.read_exact(&mut body);
                let key: Vec<&str> = line.split_whitespace().take(2).collect();
                let key = key.join(" ");
                log.lock()
                    .unwrap()
                    .push(format!("{key} {}", String::from_utf8_lossy(&body)));
                let reply = routes
                    .iter()
                    .find(|(k, _)| *k == key)
                    .map(|(_, v)| v.clone())
                    .unwrap_or_else(|| response(404, "text/plain", "nope"));
                let _ = stream.write_all(reply.as_bytes());
            }
        });
        Server { origin, seen }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn abort_and_timeout() {
        let f = Flight::new("t1");
        abort("t1");
        let r = f
            .run(Duration::from_secs(5), std::future::pending::<()>())
            .await;
        assert_eq!(r, Err(Stop::Aborted));
        assert_eq!(Stop::Aborted.message(), "This operation was aborted");
        let r = f
            .run(Duration::from_millis(10), std::future::pending::<()>())
            .await;
        assert_eq!(r, Err(Stop::TimedOut));
        assert_eq!(Stop::TimedOut.message(), "Request timed out.");
        assert!(is_ipv6_link_local("fe80::1".parse().unwrap()));
        assert!(!is_ipv6_link_local("::1".parse().unwrap()));
        assert_eq!(f.run(Duration::from_secs(1), async { 7 }).await, Ok(7));
        drop(f);
        assert!(table().get("t1").is_none());
    }
}
