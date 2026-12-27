import { useT, tp } from '../i18n'
import type { Disposition, FieldChange, PaperChange } from '../git/changes'
import type { FieldValue } from '../model/annotations'

export interface FieldReviewData {
  changes: {
    papers: PaperChange[]
    fields: FieldChange[]
  }
  decisions: Record<string, Disposition>
}

interface GitFieldReviewSectionProps {
  relPath: string
  review: FieldReviewData
  bookkeepingPaperCount: number
  formatValue: (value: FieldValue) => string
  onRefresh: () => void
  onSetAll: (disposition: Disposition) => void
  onSetOne: (id: string, disposition: Disposition) => void
}

/**
 * Field-level review queue inside `GitDialog`: bulk Use/Ignore/Discard actions
 * plus per-paper and per-field rows.
 */
export function GitFieldReviewSection({
  relPath,
  review,
  bookkeepingPaperCount,
  formatValue,
  onRefresh,
  onSetAll,
  onSetOne,
}: GitFieldReviewSectionProps) {
  const t = useT()
  const reviewRowCount = review.changes.fields.length + review.changes.papers.length

  return (
    <>
      <div className="git-changes-head">
        <strong>{t('git.dialog.yourChanges', { path: relPath, count: reviewRowCount })}</strong>
        <button type="button" className="icon-btn" title={t('git.dialog.refresh')} onClick={onRefresh}>
          ↻
        </button>
      </div>
      <p className="git-muted">{t('git.dialog.reviewExplanation')}</p>
      {/* These have no row of their own and are carried regardless of
          what is decided above (see `BOOKKEEPING_FIELDS`), so the one
          thing this list must not be is invisible. */}
      {bookkeepingPaperCount > 0 && (
        <p className="git-muted">{tp('git.dialog.bookkeeping', bookkeepingPaperCount)}</p>
      )}
      <div className="git-field-review-bulk">
        <button type="button" onClick={() => onSetAll('use')} title={t('git.dialog.useAllTitle')}>
          {t('git.dialog.useAll')}
        </button>
        <button type="button" onClick={() => onSetAll('ignore')} title={t('git.dialog.ignoreAllTitle')}>
          {t('git.dialog.ignoreAll')}
        </button>
        <button type="button" onClick={() => onSetAll('discard')} title={t('git.dialog.discardAllTitle')}>
          {t('git.dialog.discardAll')}
        </button>
      </div>
      <ul className="git-field-rows">
        {review.changes.papers.map((pc) => (
          <PaperChangeRow
            key={pc.id}
            change={pc}
            disposition={review.decisions[pc.id] ?? 'use'}
            onSet={(d) => onSetOne(pc.id, d)}
          />
        ))}
        {review.changes.fields.map((fc) => (
          <FieldChangeRow
            key={fc.id}
            change={fc}
            disposition={review.decisions[fc.id] ?? 'use'}
            formatValue={formatValue}
            onSet={(d) => onSetOne(fc.id, d)}
          />
        ))}
      </ul>
    </>
  )
}

interface DispositionButtonsProps {
  disposition: Disposition
  onSet: (d: Disposition) => void
}

/**
 * Use/Ignore grouped on the left, Discard alone on the right — Discard is a
 * different kind of decision (it reverts an edit rather than choosing what to
 * do with it); `.git-field-row-actions`'s `space-between` pins the two groups apart.
 */
function DispositionButtons({ disposition, onSet }: DispositionButtonsProps) {
  const t = useT()
  return (
    <div className="git-field-row-actions" role="group">
      <div className="git-disposition-group">
        <button
          type="button"
          className={`git-disposition-btn${disposition === 'use' ? ' active' : ''}`}
          title={t('git.dialog.useTitle')}
          onClick={() => onSet('use')}
        >
          {t('git.dialog.use')}
        </button>
        <button
          type="button"
          className={`git-disposition-btn${disposition === 'ignore' ? ' active' : ''}`}
          title={t('git.dialog.ignoreTitle')}
          onClick={() => onSet('ignore')}
        >
          {t('git.dialog.ignore')}
        </button>
      </div>
      <button
        type="button"
        className={`git-disposition-btn git-disposition-discard${disposition === 'discard' ? ' active' : ''}`}
        title={t('git.dialog.discardTitle')}
        onClick={() => onSet('discard')}
      >
        {t('git.dialog.discard')}
      </button>
    </div>
  )
}

function FieldChangeRow({
  change,
  disposition,
  formatValue,
  onSet,
}: {
  change: FieldChange
  disposition: Disposition
  formatValue: (value: FieldValue) => string
  onSet: (d: Disposition) => void
}) {
  const t = useT()
  return (
    <li className={`git-field-row${disposition === 'discard' ? ' is-discard' : ''}`}>
      <div className="git-field-row-head">
        <span className="git-field-row-paper">{change.paperTitle}</span>
        <span className="git-field-row-label">{change.label}</span>
      </div>
      <div className="git-field-row-values">
        <span className="git-field-row-was" title={t('git.field.committedValue')}>
          {t('git.field.was')}: {formatValue(change.headValue)}
        </span>
        <span className="git-field-row-now" title={t('git.field.workingValue')}>
          {t('git.field.now')}: {formatValue(change.workingValue)}
        </span>
      </div>
      <DispositionButtons disposition={disposition} onSet={onSet} />
    </li>
  )
}

function PaperChangeRow({
  change,
  disposition,
  onSet,
}: {
  change: PaperChange
  disposition: Disposition
  onSet: (d: Disposition) => void
}) {
  const t = useT()
  return (
    <li className={`git-field-row${disposition === 'discard' ? ' is-discard' : ''}`}>
      <div className="git-field-row-head">
        <span className="git-field-row-label">
          {change.kind === 'added' ? t('git.paper.added') : t('git.paper.removed')}: {change.paperTitle}
        </span>
      </div>
      <DispositionButtons disposition={disposition} onSet={onSet} />
    </li>
  )
}
