/**
 * Background fetch interval and local-config refusal rule (authoritative
 * enforcement lives in `src-tauri/src/git/setup.rs`; `FETCH_COMMAND_KEYS` and
 * `backgroundFetchAllowed` remain exported for `samples/git-scenarios/`).
 */

// [impl->req~git-425~1]
/** How often the background fetch runs while a project in a repository is open. */
export const BACKGROUND_FETCH_INTERVAL_MS = 120_000

/**
 * Repository-local config keys under which git runs a command during a fetch,
 * or which can bring in more config that might: as `git config --get-regexp`
 * matches them, against names git has already lower-cased.
 */
export const FETCH_COMMAND_KEYS =
  '^(core\\.(sshcommand|gitproxy|askpass)|credential\\..*helper|remote\\..*\\.(uploadpack|receivepack)|include\\.path|includeif\\..*\\.path)$'

/** Is this repository's own config free of anything a background fetch would
 *  run? `localKeyNames` is `git config --local --name-only --get-regexp`
 *  output for {@link FETCH_COMMAND_KEYS}: one matching name per line. */
export function backgroundFetchAllowed(localKeyNames: string): boolean {
  return localKeyNames.trim() === ''
}
