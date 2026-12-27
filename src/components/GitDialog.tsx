// [impl->req~git-540~1]
import { useT, t, tp } from '../i18n'
import { useGitStore } from '../state/gitStore'
import { useStore } from '../state/store'
import { diffLines } from '../git/output'
import { annotationsRelDir } from '../git/relpath'
import { isFeedbackPath } from '../model/annotationsDir'
import { papersWithBookkeepingChanges } from '../git/changes'
import type { FieldValue } from '../model/annotations'
import { GitStashSection } from './GitStashSection'
import { GitFieldReviewSection } from './GitFieldReviewSection'
import { GitChangesList } from './GitChangesList'
import { AutoGrowTextarea } from './AutoGrowTextarea'
import '../styles/git.css'
import { Modal } from './Modal'

/** Sentinel for "New branch…" in the branch `<select>` — never a real branch name. */
const NEW_BRANCH_OPTION = '__sailor_new_branch__'

/** Sentinel for "- Delete branch…" — same trick as `NEW_BRANCH_OPTION`. */
const DELETE_BRANCH_OPTION = '__sailor_delete_branch__'

/**
 * Confirm text for committing while a Discard row is mixed in among Use rows —
 * `composeContents` reverts every Discard field and `runCommit` writes that to
 * disk unconditionally, previously with no warning. `null` means proceed
 * without asking (no Discard row, or the discard-only path handles it instead).
 */
export function mixedDiscardConfirmMessage(
  discardOnlyMode: boolean,
  hasDiscardRow: boolean,
  fieldDiscardCount: number,
  paperDiscardCount: number,
  relPath: string,
): string | null {
  if (discardOnlyMode || !hasDiscardRow) return null

  // Field-only wording, kept byte-for-byte from before `paperDiscardCount` existed.
  if (paperDiscardCount === 0) {
    return tp('git.dialog.discardFields', fieldDiscardCount, { path: relPath })
  }

  // A `PaperChange` marked Discard deletes the paper and all its annotation
  // files, not just "a field" — worth its own sentence rather than folding
  // into the old shared count.
  const paperPart = tp('git.dialog.discardPapers', paperDiscardCount)
  if (fieldDiscardCount === 0) {
    return t('git.dialog.discardPapersConfirm', { paper: paperPart })
  }
  const fieldPart = tp('git.dialog.discardFieldsPart', fieldDiscardCount, { path: relPath })
  return t('git.dialog.discardPapersAndFieldsConfirm', { paper: paperPart, fields: fieldPart })
}

/**
 * Is `path` the open project's own tracked file, or under its `annotations/`
 * folder? Independent of whether field review is currently available (review
 * is routinely absent, e.g. a marks-only edit); those rows then fall back to
 * the plain whole-file checkbox instead, but never get the per-file ↺ — there
 * is no committed copy of an untracked annotation file to recover from.
 * Exported for `GitDialog.test.ts`; real enforcement is server-side in
 * `git:discardFile`.
 */
export function isProjectOwnPath(path: string, relPath: string, dir: string = annotationsRelDir(relPath)): boolean {
  return path === relPath || path === dir || path.startsWith(`${dir}/`)
}

/**
 * Formats an annotation field value for the Git field review and commit history
 * panels (value-only, unlike `ConflictResolutionDialog`'s type-aware formatter).
 * Exported for `GitHistoryDialog`.
 */
export function formatValue(value: FieldValue): string {
  if (value === undefined || value === null) return t('git.dialog.empty')
  if (typeof value === 'boolean') return value ? t('git.dialog.yes') : t('git.dialog.no')
  if (typeof value === 'string' && value.trim() === '') return t('git.dialog.empty')
  return String(value)
}

/**
 * Git — changes, a diff, a commit message, Pull, Push. Shown for the open
 * project's own repository (`useGitStore().repo`).
 *
 * The project's own file gets field-level review (`panel.fieldReview`)
 * whenever `refreshFieldReview` (gitStore.ts) makes one available; otherwise
 * it keeps the plain whole-file checkbox, like every other changed file.
 */
export function GitDialog() {
  const t = useT()
  const panel = useGitStore((s) => s.panel)
  const repo = useGitStore((s) => s.repo)
  const branches = useGitStore((s) => s.branches)
  const requestSwitchBranch = useGitStore((s) => s.requestSwitchBranch)
  const openNewBranchPrompt = useGitStore((s) => s.openNewBranchPrompt)
  const closePanel = useGitStore((s) => s.closePanel)
  const refreshStatus = useGitStore((s) => s.refreshStatus)
  const toggleSelected = useGitStore((s) => s.toggleSelected)
  const setFieldDisposition = useGitStore((s) => s.setFieldDisposition)
  const setAllFieldDispositions = useGitStore((s) => s.setAllFieldDispositions)
  const setCommitMessage = useGitStore((s) => s.setCommitMessage)
  const setAmend = useGitStore((s) => s.setAmend)
  const runCommit = useGitStore((s) => s.runCommit)
  const runDiscard = useGitStore((s) => s.runDiscard)
  const runPush = useGitStore((s) => s.runPush)
  const runPull = useGitStore((s) => s.runPull)
  const runUndoMerge = useGitStore((s) => s.runUndoMerge)
  const openMergeBranchPrompt = useGitStore((s) => s.openMergeBranchPrompt)
  const openDeleteBranchPrompt = useGitStore((s) => s.openDeleteBranchPrompt)
  const openHistory = useGitStore((s) => s.openHistory)
  const runDiscardFile = useGitStore((s) => s.runDiscardFile)
  const dismissPanelMessage = useGitStore((s) => s.dismissPanelMessage)

  const dirty = useStore((s) => s.dirty)
  const save = useStore((s) => s.save)

  if (!panel || !repo) return null
  // The merge resolution dialog takes over from here — see GitMergeDialog.
  if (panel.merge) return null
  // Ditto for the delete-branch confirm and the history panel.
  if (panel.deleteBranchPrompt) return null
  if (panel.history) return null

  const working = panel.phase === 'working'
  const review = panel.fieldReview
  // The project's own rows live in the field-review list below when there is
  // one; otherwise they fall back to the plain checkbox (see `isProjectOwnPath`).
  const changes = (panel.status?.changes ?? []).filter(
    // Feedback files are plain files: field review never covers them.
    (c) => !review || !isProjectOwnPath(c.path, repo.relPath, repo.annotationsDir) || isFeedbackPath(c.path.slice(repo.annotationsDir.length + 1)),
  )
  // The switcher only ever offers local branches — checking out a
  // remote-tracking ref would detach HEAD. The merge picker takes both.
  const localBranches = branches.filter((b) => !b.remote)
  const mergeable = branches.filter((b) => !b.current)
  const selectedCount = Object.keys(panel.selected).length
  const hasUntracked = changes.some((c) => c.code === '??')
  const bookkeepingPapers = review ? papersWithBookkeepingChanges(review.head, review.working) : []

  // What the review's rows resolve to (absent means 'use', same default as `composeContents`).
  const reviewDispositions = review
    ? [...review.changes.papers, ...review.changes.fields].map((r) => review.decisions[r.id] ?? 'use')
    : []
  const hasUseRow = reviewDispositions.includes('use')
  const hasDiscardRow = reviewDispositions.includes('discard')
  // Separate counts for `mixedDiscardConfirmMessage` — a discarded paper isn't "a field".
  const paperDiscardCount = review
    ? review.changes.papers.filter((p) => (review.decisions[p.id] ?? 'use') === 'discard').length
    : 0
  const fieldDiscardCount = review
    ? review.changes.fields.filter((f) => (review.decisions[f.id] ?? 'use') === 'discard').length
    : 0
  // Nothing else selected and every review row is Ignore or Discard — nothing to commit.
  const discardOnlyMode = !!review && selectedCount === 0 && !hasUseRow && hasDiscardRow
  // Same, but no row is even marked Discard — genuinely nothing pending either way.
  const nothingPending = !!review && selectedCount === 0 && !hasUseRow && !hasDiscardRow

  const requestClose = () => closePanel()

  const runPrimaryAction = () => {
    if (!discardOnlyMode) {
      const msg = mixedDiscardConfirmMessage(discardOnlyMode, hasDiscardRow, fieldDiscardCount, paperDiscardCount, repo.relPath)
      if (msg && !window.confirm(msg)) return
      if (panel.amend && !window.confirm(t('git.dialog.amendConfirm'))) {
        return
      }
      void runCommit()
      return
    }
    const n = reviewDispositions.filter((d) => d === 'discard').length
    // Same reasoning as `mixedDiscardConfirmMessage`: a discarded paper deletes files, not just reverts a value.
    const msg =
      paperDiscardCount > 0
        ? tp('git.dialog.discardOnly.withPapers', n, {
            path: repo.relPath,
            papers: tp('git.dialog.discardOnly.papers', paperDiscardCount),
          })
        : tp('git.dialog.discardOnly.plain', n, { path: repo.relPath })
    if (window.confirm(msg)) void runDiscard()
  }

  return (
    <Modal onClose={requestClose} className="git-dialog" aria-label={t('settings.section.git')}>
      <div className="modal-head">
        <strong>
          {t('settings.section.git')} —{' '}
          {repo.branch && localBranches.length > 0 ? (
            <select
              className="git-branch-select"
              aria-label={t('git.dialog.switchBranch')}
              value={repo.branch}
              disabled={working}
              onChange={(e) => {
                if (e.target.value === NEW_BRANCH_OPTION) openNewBranchPrompt()
                else if (e.target.value === DELETE_BRANCH_OPTION) openDeleteBranchPrompt()
                else requestSwitchBranch(e.target.value)
              }}
            >
              {localBranches.map((b) => (
                <option key={b.name} value={b.name}>
                  {b.name}
                </option>
              ))}
              <option value={NEW_BRANCH_OPTION}>{t('git.dialog.newBranchOption')}</option>
              {localBranches.some((b) => !b.current) && (
                <option value={DELETE_BRANCH_OPTION}>{t('git.dialog.deleteBranchOption')}</option>
              )}
            </select>
          ) : (
            (repo.branch ?? t('git.common.detachedHead'))
          )}
          <span className="git-upstream"> ▸ {repo.upstream ?? t('git.dialog.noUpstream')}</span>
        </strong>
        <div className="modal-head-actions">
          {mergeable.length > 0 && (
            <button
              type="button"
              className="git-header-action-btn"
              title={t('git.dialog.mergeBranchTitle')}
              disabled={working || dirty}
              onClick={openMergeBranchPrompt}
            >
              {t('git.dialog.mergeBranch')}
            </button>
          )}
          <button
            type="button"
            className="git-header-action-btn"
            title={t('git.dialog.historyTitle', { path: repo.relPath })}
            disabled={working}
            onClick={() => void openHistory()}
          >
            {t('git.dialog.history')}
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={requestClose}
            title={t('common.close')}
            aria-label={t('common.close')}
          >
            ×
          </button>
        </div>
      </div>

      <div className="modal-body">
        {dirty && (
          <div className="git-dirty-banner">
            {t('git.dialog.dirtyBanner')}
            <button type="button" onClick={() => void save()} title={t('git.dialog.saveProjectTitle')}>
              {t('git.dialog.saveProject')}
            </button>
          </div>
        )}

        <label className="git-field-label" htmlFor="git-commit-message">
          {t('git.dialog.commitMessage')}
        </label>
        <AutoGrowTextarea
          id="git-commit-message"
          className="git-commit-message"
          value={panel.message}
          placeholder={t('git.dialog.commitPlaceholder')}
          collapseOnBlur
          onChange={setCommitMessage}
        />
        <label className="git-amend-checkbox">
          <input
            type="checkbox"
            checked={panel.amend}
            disabled={working || dirty}
            onChange={(e) => void setAmend(e.target.checked)}
          />
          {t('git.dialog.amendPrevious')}
        </label>

        <div className="git-panel-actions">
          <button
            type="button"
            className={`primary${discardOnlyMode ? ' danger' : ''}`}
            title={nothingPending ? t('git.dialog.nothingPendingTitle') : undefined}
            disabled={
              working ||
              dirty ||
              (selectedCount === 0 && !review) ||
              nothingPending ||
              (!discardOnlyMode && !panel.message.trim())
            }
            onClick={runPrimaryAction}
          >
            {discardOnlyMode ? t('git.dialog.discardAll') : panel.amend ? 'Amend' : 'Commit'}
          </button>
          <div className="git-panel-actions-right">
            <button
              type="button"
              disabled={working || dirty || !repo.upstream}
              onClick={() => void runPull((summary) => window.confirm(summary))}
              title={t('git.dialog.pullTitle')}
            >
              Pull
            </button>
            <button
              type="button"
              disabled={working || dirty}
              onClick={() => {
                // [impl->req~git-190~1]
                // [impl->req~git-490~1]
                const ok = window.confirm(t('git.dialog.undoMergeConfirm'))
                if (ok) void runUndoMerge()
              }}
              title={t('git.dialog.undoMergeTitle')}
            >
              {t('git.dialog.undoMerge')}
            </button>
            <button
              type="button"
              disabled={working}
              onClick={() => void runPush()}
              title={t('git.dialog.pushTitle')}
            >
              Push
            </button>
          </div>
        </div>

        {review && (
          <GitFieldReviewSection
            relPath={repo.relPath}
            review={review}
            bookkeepingPaperCount={bookkeepingPapers.length}
            formatValue={formatValue}
            onRefresh={() => void refreshStatus()}
            onSetAll={setAllFieldDispositions}
            onSetOne={setFieldDisposition}
          />
        )}

        <GitChangesList
          changes={changes}
          hasFieldReview={!!review}
          loading={panel.phase === 'loading'}
          working={working}
          selected={panel.selected}
          relPath={repo.relPath}
          annotationsDir={repo.annotationsDir}
          isOwnPath={isProjectOwnPath}
          onRefresh={() => void refreshStatus()}
          onToggleSelected={toggleSelected}
          onDiscardFile={(path) => void runDiscardFile(path)}
        />

        {panel.status?.diff && (
          <details className="git-diff-details">
            <summary>{review ? t('git.dialog.rawDiff') : t('git.dialog.diff')}</summary>
            <pre className="git-diff">
              {diffLines(panel.status.diff).map((line, i) => (
                // Index is safe here: this list is a pure function of the diff
                // text and re-renders wholesale whenever it changes, never
                // reordered or edited in place.
                <span key={i} className={`git-diff-line git-diff-${line.kind}`}>
                  {line.text}
                  {'\n'}
                </span>
              ))}
            </pre>
          </details>
        )}
        {panel.status?.diffTruncated && <p className="git-muted">{t('git.dialog.diffTruncated')}</p>}
        {hasUntracked && <p className="git-muted">{t('git.dialog.untrackedNoDiff')}</p>}

        <GitStashSection disabled={working || !!panel.merge} />

        {(panel.error || panel.notice) && (
          <div className={panel.error ? 'git-message git-message-error' : 'git-message git-message-notice'}>
            <pre className="git-message-text">{panel.error ?? panel.notice}</pre>
            <button
              type="button"
              className="icon-btn"
              onClick={dismissPanelMessage}
              title={t('git.dialog.dismissMessageTitle')}
              aria-label={t('git.common.dismiss')}
            >
              ×
            </button>
          </div>
        )}
      </div>
    </Modal>
  )
}
