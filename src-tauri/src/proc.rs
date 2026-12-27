//! Shared subprocess and blocking-task helpers.

use crate::authz::{err, Session};
use std::ffi::OsStr;
use std::process::{Command, Output, Stdio};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Manager};

#[cfg(windows)]
pub(crate) const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// A synchronous `Command` that never flashes a console window on Windows.
pub(crate) fn command_hidden(program: impl AsRef<OsStr>) -> Command {
    #[allow(unused_mut)]
    let mut cmd = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

/// A `tokio::process::Command` that never flashes a console window on Windows.
pub(crate) fn tokio_command_hidden(program: impl AsRef<OsStr>) -> tokio::process::Command {
    #[allow(unused_mut)]
    let mut cmd = tokio::process::Command::new(program);
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    cmd
}

/// Runs a subprocess asynchronously with `stdin(null)`, `kill_on_drop(true)`, and a timeout.
pub(crate) async fn run_with_timeout(
    cmd: impl AsRef<OsStr>,
    args: &[&str],
    limit: Duration,
) -> Result<Output, String> {
    let mut c = tokio_command_hidden(cmd);
    c.args(args).kill_on_drop(true).stdin(Stdio::null());
    tokio::time::timeout(limit, c.output())
        .await
        .map_err(|_| "timed out".to_string())?
        .map_err(err)
}

/// Runs blocking filesystem I/O or a native dialog off the async worker pool.
pub(crate) async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(err)?
}

/// Runs a session-backed blocking handler off the async worker pool.
pub(crate) async fn blocking_session<T: Send + 'static>(
    app: AppHandle,
    f: impl FnOnce(&Mutex<Session>) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    blocking(move || f(&app.state::<Mutex<Session>>())).await
}
