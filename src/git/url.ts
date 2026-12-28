// [impl->req~git-60~1]
const ALLOWED_SCHEMES = ['https://', 'http://', 'ssh://', 'git://', 'git+ssh://', 'file://']

/** scp-like shorthand: user@host:path (but not user@host:/abs — that's ssh:// territory
 *  spelled with a drive-letter-free colon; a *following* slash is a Windows path instead). */
const SCP_LIKE = /^[\w.+-]+@[\w.-]+:(?!\/)/

/**
 * The directory name `git clone <url>` would create — so the dialog can show the
 * reviewer where the repository will actually land before they confirm. Null when
 * no safe name can be derived, which is also what disables the Clone button —
 * the rejection is what stops `join(parent, name)` escaping the folder the user
 * chose (a name of "." or ".." or one containing a separator would).
 */
export function repoNameFromUrl(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  const url = trimmed.split('#')[0].split('?')[0]
  if (!url) return null

  // Strip a recognized scheme — and, for one, the authority before the first
  // "/" that follows it (a domain name is not a repository name) — or the
  // scp-like "user@host:" prefix, leaving just the path to derive a name from.
  // A bare local path (POSIX or Windows) has neither, so it passes through as-is.
  let path: string
  const scheme = ALLOWED_SCHEMES.find((s) => url.toLowerCase().startsWith(s))
  if (scheme) {
    const rest = url.slice(scheme.length)
    if (rest.startsWith('/')) {
      path = rest // e.g. file:///abs/repo — no authority component
    } else {
      const slash = rest.indexOf('/')
      path = slash === -1 ? '' : rest.slice(slash)
    }
  } else {
    const scp = SCP_LIKE.exec(url)
    path = scp ? url.slice(scp[0].length) : url
  }

  const segs = path.split(/[/\\]/).filter(Boolean)
  let name = segs[segs.length - 1]
  if (!name) return null
  if (name.endsWith('.git')) name = name.slice(0, -4)
  if (!name || name === '.' || name === '..' || /\0/.test(name)) return null
  return name
}
