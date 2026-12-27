/**
 * Recent-projects list, persisted in localStorage. Entries are platform-opaque:
 * on the desktop `id` is the absolute file path; in the browser it is a key into
 * the IndexedDB handle store (see idb.ts). Newest first, capped at MAX_RECENTS.
 */

// [impl->req~plt-140~1]
// [impl->req~plt-150~1]
export interface RecentEntry {
  id: string
  /** File name, e.g. "review.json". */
  name: string
  /** Full path — desktop only. Shown so same-named projects can be told apart. */
  path?: string
  /** The project's own title, when its JSON sets one. Preferred over `name`. */
  title?: string
  /**
   * Whether the file is currently reachable. Computed at runtime (never
   * persisted): a missing file keeps its entry — the user may plug the drive
   * back in — it is just shown greyed out and can't be opened.
   */
  available?: boolean
}

export const MAX_RECENTS = 5

/**
 * A path short enough to sit in a recents button, keeping the *end* — the
 * folder and file name are what distinguish two projects called `review.json`,
 * so the head is what gets dropped.
 *
 * Done here rather than with CSS: left-truncating with `direction: rtl` also
 * reorders the leading "/" and fights the bidi algorithm, and CSS can only
 * ellipsize the tail. The full path is still shown on hover.
 */
export function shortenPath(path: string, keepSegments = 3): string {
  const parts = path.split(/[\\/]/).filter(Boolean)
  if (parts.length <= keepSegments) return path
  return `…/${parts.slice(-keepSegments).join('/')}`
}

export interface FormattedRecentItem {
  label: string
  where: string
  shortWhere: string
  missing: boolean
}

/** Common display fields derived from a recent-project entry (welcome screen and File menu). */
export function formatRecentItem(item: RecentEntry): FormattedRecentItem {
  const label = item.title || item.name
  const where = item.path ?? item.name
  return {
    label,
    where,
    shortWhere: shortenPath(where),
    missing: item.available === false,
  }
}

export function readRecents(key: string): RecentEntry[] {
  try {
    const raw = localStorage?.getItem(key)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((e) => e && typeof e.id === 'string' && typeof e.name === 'string')
      .slice(0, MAX_RECENTS)
  } catch {
    return []
  }
}

function write(key: string, list: RecentEntry[]): void {
  try {
    // `available` is a runtime observation, not part of the remembered entry.
    const persisted = list.slice(0, MAX_RECENTS).map(({ available: _drop, ...rest }) => rest)
    localStorage?.setItem(key, JSON.stringify(persisted))
  } catch {
    /* ignore */
  }
}

/** Move/insert `entry` to the front (dedup by id), cap the list, persist, return it. */
export function pushRecent(key: string, entry: RecentEntry): RecentEntry[] {
  const list = [entry, ...readRecents(key).filter((e) => e.id !== entry.id)].slice(0, MAX_RECENTS)
  write(key, list)
  return list
}

/**
 * Persist a refreshed list as-is (order preserved). Used after re-reading each
 * project's current title from disk, so the fresh titles survive a restart.
 */
export function replaceRecents(key: string, list: RecentEntry[]): RecentEntry[] {
  write(key, list)
  return list
}

/** Remove an entry by id (e.g. when the file can no longer be opened), persist, return the rest. */
export function removeRecent(key: string, id: string): RecentEntry[] {
  const list = readRecents(key).filter((e) => e.id !== id)
  write(key, list)
  return list
}
