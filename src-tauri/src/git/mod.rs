//! `git:*` handlers. git runs as a child process with a fixed argument vector,
//! hardened config and environment, and a timeout. The string validators here
//! are the trust-boundary copies of src/git/{url,ref,relpath}.ts. Raw output that
//! Electron passed through (status porcelain, diff) still crosses to TypeScript.

mod branch;
mod commands;
mod merge;
mod parse;
mod runner;
mod setup;
mod snapshot;
mod stash;
#[cfg(test)]
mod tests;
mod validate;

pub use commands::*;
