import { useT } from '../i18n'
import type { GitFileChange } from '../git/types'

interface GitChangesListProps {
  changes: GitFileChange[]
  hasFieldReview: boolean
  loading: boolean
  working: boolean
  selected: Record<string, boolean>
  relPath: string
  annotationsDir: string
  isOwnPath: (path: string, relPath: string, annotationsDir: string) => boolean
  onRefresh: () => void
  onToggleSelected: (path: string) => void
  onDiscardFile: (path: string) => void
}

/**
 * File-level git changes list inside `GitDialog`, with selection checkboxes
 * and per-file discard/delete controls.
 */
export function GitChangesList({
  changes,
  hasFieldReview,
  loading,
  working,
  selected,
  relPath,
  annotationsDir,
  isOwnPath,
  onRefresh,
  onToggleSelected,
  onDiscardFile,
}: GitChangesListProps) {
  const t = useT()

  return (
    <>
      <div className="git-changes-head">
        <strong>
          {hasFieldReview
            ? t('git.dialog.otherChanges', { count: changes.length })
            : t('git.dialog.changes', { count: changes.length })}
        </strong>
        {!hasFieldReview && (
          <button type="button" className="icon-btn" title={t('git.dialog.refresh')} onClick={onRefresh}>
            ↻
          </button>
        )}
      </div>

      {loading ? (
        <p className="git-muted">{t('git.dialog.readingStatus')}</p>
      ) : changes.length === 0 ? (
        <p className="git-muted">
          {hasFieldReview ? t('git.dialog.nothingElseChanged') : t('git.dialog.nothingChanged')}
        </p>
      ) : (
        <ul className="git-changes">
          {changes.map((c) => {
            // Own project files never get this button (see `isProjectOwnPath`); `git:discardFile` enforces it server-side too.
            const isOwn = isOwnPath(c.path, relPath, annotationsDir)
            // `git status --porcelain` reports an untracked dir as one record, e.g. `?? exports/`.
            const isDir = c.path.endsWith('/')
            // A rename needs more than one `checkout` to undo, and an unresolved conflict has no single well-defined "discard".
            const discardable = !isOwn && !c.from && !c.unmerged
            const untracked = c.code.startsWith('?')
            const discard = () => {
              // [impl->req~git-190~1]
              const ok = window.confirm(
                untracked
                  ? isDir
                    ? t('git.dialog.deleteUntrackedFolderConfirm', { path: c.path })
                    : t('git.dialog.deleteUntrackedFileConfirm', { path: c.path })
                  : t('git.dialog.discardFileConfirm', { path: c.path }),
              )
              if (ok) onDiscardFile(c.path)
            }
            const title = isOwn
              ? t('git.dialog.ownFileTitle')
              : discardable
                ? untracked
                  ? isDir
                    ? t('git.dialog.deleteUntrackedFolderTitle')
                    : t('git.dialog.deleteUntrackedFileTitle')
                  : t('git.dialog.discardFileTitle')
                : t('git.dialog.notDiscardableTitle')
            return (
              <li key={c.path} className="git-change-row">
                <label>
                  <input
                    type="checkbox"
                    checked={!!selected[c.path]}
                    onChange={() => onToggleSelected(c.path)}
                  />
                  <span className="git-change-code">{c.code}</span>
                  <span className="git-change-path">
                    {c.from ? `${c.from} → ${c.path}` : c.path}
                  </span>
                </label>
                <button
                  type="button"
                  className="icon-btn"
                  title={title}
                  aria-label={
                    isOwn
                      ? t('git.dialog.cannotDiscardHere', { path: c.path })
                      : untracked
                        ? t('git.dialog.deletePath', { path: c.path })
                        : t('git.dialog.discardPath', { path: c.path })
                  }
                  disabled={working || !discardable}
                  onClick={discard}
                >
                  ↺
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}
