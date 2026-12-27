import { Fragment, useState } from 'react'
import type { AiMode, PaperNotes, PaperSkip, RecheckRow, ReviewRow } from '../state/aiStore'
import { resolvePath } from '../llm/paths'
import type { FieldValue } from '../model/annotations'
import type { ResolvedDef } from '../model/schema'
import { useT, tp } from '../i18n'
import { FieldValueInput } from './FieldValueInput'
import { AiNotesList, AiRunUsage } from './aiShared'
import { confidenceLabel, pathLabel } from './aiDialogHelpers'

interface AiReviewPhaseProps {
  allPapers: boolean
  batchDone: number
  batchTotal: number
  skippedPapers: PaperSkip[]
  rows: ReviewRow[]
  paperOrder: string[]
  recheckRows: RecheckRow[]
  runErrors: { paperId: string; paperTitle: string; message: string }[]
  notes: PaperNotes[]
  mode: AiMode
  schema: ResolvedDef[]
  attentionOnly: boolean
  spendCapHit: boolean
  spentSoFar: number
  capKnown: boolean
  usage: { calls: number; inputTokens: number; outputTokens: number }
  totalWebSearches: number
  onSetAttentionOnly: (v: boolean) => void
  onResumeBatch: () => void
  onSetAllRows: (checked: boolean) => void
  onToggleRow: (index: number, checked: boolean) => void
  onEditRow: (index: number, raw: unknown) => string | null
  onToggleRecheckRow: (index: number, checked: boolean) => void
  onJumpToEvidence: (paperId: string, quote: string) => void
  onClose: () => void
  onDiscard: () => void
  onApply: () => void
}

/** Review phase of `AiDialog`: proposed values table, re-check rows, notes, usage, and apply controls. */
export function AiReviewPhase({
  allPapers,
  batchDone,
  batchTotal,
  skippedPapers,
  rows,
  paperOrder,
  recheckRows,
  runErrors,
  notes,
  mode,
  schema,
  attentionOnly,
  spendCapHit,
  spentSoFar,
  capKnown,
  usage,
  totalWebSearches,
  onSetAttentionOnly,
  onResumeBatch,
  onSetAllRows,
  onToggleRow,
  onEditRow,
  onToggleRecheckRow,
  onJumpToEvidence,
  onClose,
  onDiscard,
  onApply,
}: AiReviewPhaseProps) {
  const t = useT()
  const checkedCount = rows.filter((r) => r.checked).length
  // "Needs attention": still unticked, or flagged when it started that way
  // and the reviewer re-ticked it (REQ-LLM-580) — feeds both the header note
  // and the attention-only filter.
  const attentionRows = rows.filter((r) => r.flagged || !r.checked)
  const tickedReplacements = recheckRows.filter((r) => r.outcome.verdict === 'disagree' && r.checked).length
  const applyCount = checkedCount + tickedReplacements
  const grouped = paperOrder.length > 1

  return (
    <>
      {allPapers && batchTotal > 0 && batchDone < batchTotal && (
        <p className="ai-note">
          <button type="button" onClick={onResumeBatch} title={t('ai.review.continueTitle')}>
            {tp('ai.review.continueRemaining', batchTotal - batchDone)}
          </button>
        </p>
      )}

      <SkippedPapers papers={skippedPapers} />

      {rows.length === 0 && recheckRows.length === 0 ? (
        <>
          <p>{t('ai.review.noValues')}</p>
          <RunErrors errors={runErrors} />
          {notes.map((n) => (
            <ReviewNotes key={n.paperId} notes={n} />
          ))}
          <div className="ai-foot">
            <button type="button" className="primary" onClick={onClose} title={t('ai.dialog.closeTitle')}>
              {t('common.close')}
            </button>
          </div>
        </>
      ) : (
        <>
          {rows.length > 0 && (
            <>
              <div className="ai-review-head">
                <div className="ai-select-all">
                  <button type="button" onClick={() => onSetAllRows(true)} title={t('ai.review.selectAllTitle')}>
                    {t('ai.action.selectAll')}
                  </button>
                  <button type="button" onClick={() => onSetAllRows(false)} title={t('ai.review.selectNoneTitle')}>
                    {t('ai.action.selectNone')}
                  </button>
                </div>
                <span className="ai-count">
                  {t('ai.review.selected', { checked: checkedCount, total: rows.length })}
                </span>
              </div>

              <RunErrors errors={runErrors} />

              {spendCapHit && (
                <p className="ai-note ai-cap-hit">
                  {t('ai.spendCap.hit', { amount: `$${spentSoFar.toFixed(2)}` })}
                </p>
              )}

              {attentionRows.length > 0 && (
                <p className="ai-note">{tp('ai.review.attention', attentionRows.length)}</p>
              )}
              <label className="ai-toggle-row">
                <input
                  type="checkbox"
                  checked={attentionOnly}
                  disabled={attentionRows.length === 0}
                  onChange={(e) => onSetAttentionOnly(e.target.checked)}
                />
                {t('ai.review.attentionOnly')}
              </label>

              <ReviewTable
                rows={rows}
                order={paperOrder}
                grouped={grouped}
                mode={mode}
                schema={schema}
                attentionOnly={attentionOnly}
                onToggle={onToggleRow}
                onEvidenceClick={(row) => onJumpToEvidence(row.paperId, row.suggestion.evidence)}
                onEdit={onEditRow}
              />
            </>
          )}

          <RunErrors errors={rows.length === 0 ? runErrors : []} />
          <RecheckSection
            rows={recheckRows}
            onToggle={onToggleRecheckRow}
            onEvidenceClick={(row) => onJumpToEvidence(row.paperId, row.outcome.evidence)}
          />

          {notes.map((n) => (
            <ReviewNotes key={n.paperId} notes={n} />
          ))}

          <AiRunUsage
            calls={usage.calls}
            inputTokens={usage.inputTokens}
            outputTokens={usage.outputTokens}
            webSearches={totalWebSearches}
            cost={capKnown ? spentSoFar : null}
          />

          <div className="ai-foot">
            <button type="button" onClick={onDiscard} title={t('ai.review.discardTitle')}>
              {t('ai.action.discard')}
            </button>
            <button
              type="button"
              className="primary"
              onClick={onApply}
              disabled={applyCount === 0}
              title={
                applyCount === 0
                  ? t('ai.review.applyNone')
                  : tp('ai.review.applyCount', applyCount)
              }
            >
              {t('ai.review.applyButton', { count: applyCount })}
            </button>
          </div>
        </>
      )}
    </>
  )
}

/** The model's value, as a reviewer reads it — a boolean is a tick, not the word "true". */
function ValueCell({ value }: { value: FieldValue }) {
  const t = useT()
  if (typeof value === 'boolean') {
    return (
      <span className={value ? 'ai-bool yes' : 'ai-bool no'} title={value ? t('ai.value.yes') : t('ai.value.no')}>
        {value ? '✓' : '✗'}
        <span className="ai-sr-only">{value ? t('ai.value.yes') : t('ai.value.no')}</span>
      </span>
    )
  }
  if (value === null || value === '') return <span className="ai-dash">—</span>
  return <>{String(value)}</>
}

function RunErrors({ errors }: { errors: { paperId: string; paperTitle: string; message: string }[] }) {
  return (
    <AiNotesList
      summary="ai.runErrors.failed"
      items={errors.map((e) => ({ key: e.paperId, lead: e.paperTitle, reason: e.message }))}
      rejected
    />
  )
}

// [impl->req~llm-590~1]
/** Papers the reviewer skipped mid-batch (REQ-LLM-590) — not a failure, just
 *  a note that they're still eligible for a later run/resume. */
function SkippedPapers({ papers }: { papers: PaperSkip[] }) {
  useT()
  if (papers.length === 0) return null
  return <p className="ai-note">{tp('ai.skipped.summary', papers.length)}</p>
}

// [impl->req~llm-410~1]
function JudgeCell({ row }: { row: ReviewRow }) {
  const t = useT()
  const judge = row.suggestion.judge
  if (!judge) return <span className="ai-dash">—</span>
  const label =
    judge.verdict === 'accept'
      ? t('ai.judge.accepted')
      : judge.verdict === 'revise'
        ? t('ai.judge.revise')
        : t('ai.judge.rejected')
  return (
    <>
      <span className={`ai-judge-verdict ai-judge-${judge.verdict}`}>{label}</span>
      {judge.feedback && <div className="ai-note-reason">{judge.feedback}</div>}
    </>
  )
}

// [impl->req~llm-460~1]
/** A row's evidence quote is clickable when it names a passage in the paper
 *  itself — prompt mode always (no `source`), agent mode only when it didn't
 *  hand back a web URL instead. */
function isPaperEvidence(row: ReviewRow): boolean {
  return !row.suggestion.source || row.suggestion.source === 'paper'
}

// [impl->req~llm-210~1]
// [impl->req~llm-560~1]
// [impl->req~llm-580~1]
function ReviewTable({
  rows,
  order,
  grouped,
  mode,
  schema,
  attentionOnly,
  onToggle,
  onEvidenceClick,
  onEdit,
}: {
  rows: ReviewRow[]
  order: string[]
  grouped: boolean
  mode: AiMode
  /** Resolved against a row's `suggestion.path` to know what kind of edit
   *  control to show — same schema the run itself was asked about. */
  schema: ResolvedDef[]
  /** REQ-LLM-580: when on, only unticked/flagged rows render. */
  attentionOnly: boolean
  onToggle: (index: number, checked: boolean) => void
  onEvidenceClick: (row: ReviewRow) => void
  onEdit: (index: number, raw: unknown) => string | null
}) {
  const t = useT()
  const hasCrossCheck = rows.some((r) => r.crossCheck)
  const columnCount = 5 + (mode === 'agent' ? 2 : 0) + (hasCrossCheck ? 1 : 0)

  // Which row (by its index in the full `rows` array) is being edited right
  // now, plus its in-progress draft and any validation error — local to this
  // table, reset whenever the edit is saved, cancelled, or another row's Edit
  // is clicked.
  const [editingIndex, setEditingIndex] = useState<number | null>(null)
  const [draft, setDraft] = useState<FieldValue>(null)
  const [editError, setEditError] = useState<string | null>(null)

  const startEdit = (index: number, row: ReviewRow) => {
    setEditingIndex(index)
    setDraft(row.edited && row.editedValue !== undefined ? row.editedValue : row.suggestion.value)
    setEditError(null)
  }
  const cancelEdit = () => {
    setEditingIndex(null)
    setEditError(null)
  }
  const saveEdit = (index: number) => {
    const err = onEdit(index, draft)
    if (err) {
      setEditError(err)
      return
    }
    setEditingIndex(null)
    setEditError(null)
  }

  return (
    <div className="ai-table-wrap">
      <table className="ai-table">
        <thead>
          <tr>
            <th scope="col" className="ai-col-check">
              <span className="ai-sr-only">{t('common.apply')}</span>
            </th>
            <th scope="col">{t('ai.table.field')}</th>
            <th scope="col">{t('ai.table.proposed')}</th>
            <th scope="col">{t('ai.table.evidence')}</th>
            {mode === 'agent' && <th scope="col">{t('ai.table.source')}</th>}
            {mode === 'agent' && <th scope="col">{t('ai.table.check')}</th>}
            {hasCrossCheck && <th scope="col">{t('ai.table.crossCheck')}</th>}
            <th scope="col" className="ai-col-conf">
              {t('ai.table.confidence')}
            </th>
          </tr>
        </thead>
        <tbody>
          {order.map((paperId) => {
            const allGroupRows = rows
              .map((r, i) => ({ r, i }))
              .filter(({ r }) => r.paperId === paperId)
            const groupRows = attentionOnly
              ? allGroupRows.filter(({ r }) => r.flagged || !r.checked)
              : allGroupRows
            if (groupRows.length === 0) return null
            const title = allGroupRows[0]?.r.paperTitle ?? ''
            return (
              <Fragment key={paperId}>
                {grouped && (
                  <tr key={`group-${paperId}`} className="ai-group-head">
                    <th scope="colgroup" colSpan={columnCount}>
                      {title}
                    </th>
                  </tr>
                )}
                {groupRows.map(({ r: row, i }) => {
                  const label = pathLabel(row.suggestion.path)
                  const def = resolvePath(schema, row.suggestion.path)?.def
                  return (
                    <tr key={`${row.paperId}-${row.suggestion.path}-${i}`}>
                      <td className="ai-col-check">
                        <input
                          type="checkbox"
                          checked={row.checked}
                          onChange={(e) => onToggle(i, e.target.checked)}
                          aria-label={t('ai.table.applyFor', { field: label })}
                        />
                      </td>
                      <th scope="row" className="ai-field">
                        {label}
                      </th>
                      <td className="ai-value">
                        {editingIndex === i ? (
                          <div className="ai-edit">
                            {/* [impl->req~llm-580~1] */}
                            <FieldValueInput
                              type={def?.type}
                              options={def?.type === 'string' ? def.options : undefined}
                              value={draft}
                              onChange={setDraft}
                              ariaLabel={t('ai.edit.value')}
                            />
                            <div className="ai-edit-actions">
                              <button type="button" onClick={() => saveEdit(i)} title={t('ai.edit.saveTitle')}>
                                {t('common.save')}
                              </button>
                              <button type="button" onClick={cancelEdit} title={t('ai.edit.discardTitle')}>
                                {t('common.cancel')}
                              </button>
                            </div>
                            {editError && <div className="ai-note-reason ai-edit-error">{editError}</div>}
                          </div>
                        ) : (
                          <>
                            <ValueCell
                              value={row.edited && row.editedValue !== undefined ? row.editedValue : row.suggestion.value}
                            />
                            {row.edited && (
                              <div className="ai-note-reason">
                                {t('ai.edit.edited')} <ValueCell value={row.suggestion.value} />
                              </div>
                            )}
                            <button
                              type="button"
                              className="ai-edit-btn"
                              onClick={() => startEdit(i, row)}
                              title={t('ai.edit.title')}
                            >
                              {t('common.edit')}
                            </button>
                          </>
                        )}
                      </td>
                      <td className="ai-evidence">
                        {row.suggestion.evidence ? (
                          isPaperEvidence(row) ? (
                            <button
                              type="button"
                              className="ai-evidence-link"
                              onClick={() => onEvidenceClick(row)}
                              title={t('ai.evidence.show')}
                            >
                              <q>{row.suggestion.evidence}</q>
                            </button>
                          ) : (
                            <q>{row.suggestion.evidence}</q>
                          )
                        ) : (
                          <span className="ai-dash">
                            {row.suggestion.source === 'system-one' ? t('ai.evidence.noQuoteSystemOne') : t('ai.evidence.none')}
                          </span>
                        )}
                        {row.suggestion.evidenceCheck === 'notFound' && (
                          <div>
                            <span className="ai-judge-verdict ai-judge-revise">{t('ai.evidence.notFound')}</span>
                          </div>
                        )}
                        {row.suggestion.evidenceCheck === 'wrongPage' && (
                          <div>
                            <span className="ai-judge-verdict ai-judge-revise">
                              {t('ai.evidence.wrongPage', { page: row.suggestion.page ?? '' })}
                            </span>
                          </div>
                        )}
                      </td>
                      {mode === 'agent' && (
                        <td className="ai-source">
                          {row.suggestion.source && row.suggestion.source !== 'paper' ? (
                            row.suggestion.source
                          ) : (
                            <span className="ai-dash">{t('ai.source.paper')}</span>
                          )}
                          {row.suggestion.webUnverified && (
                            <div>
                              <span className="ai-judge-verdict ai-judge-revise">{t('ai.source.webUnverified')}</span>
                            </div>
                          )}
                        </td>
                      )}
                      {mode === 'agent' && (
                        <td className="ai-check">
                          <JudgeCell row={row} />
                        </td>
                      )}
                      {hasCrossCheck && (
                        <td className="ai-check">
                          {row.crossCheck ? (
                            row.crossCheck.agrees ? (
                              <span className="ai-judge-verdict ai-judge-accept">
                                ✓ {Math.round(row.crossCheck.p * 100)}%
                              </span>
                            ) : (
                              <span className="ai-judge-verdict ai-judge-reject">
                                {t('ai.crossCheck.says', {
                                  value: String(row.crossCheck.s1Value),
                                  p: row.crossCheck.p.toFixed(2),
                                })}
                              </span>
                            )
                          ) : (
                            <span className="ai-dash">—</span>
                          )}
                        </td>
                      )}
                      <td className="ai-col-conf">{confidenceLabel(row.suggestion.confidence)}</td>
                    </tr>
                  )
                })}
              </Fragment>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

// [impl->req~llm-660~1]
/**
 * Re-check of values already in the seat. Only disagreements are actionable
 * and start unticked (a replacement overwrites a human answer); agreements and
 * "unsure" are listed collapsed for transparency.
 */
function RecheckSection({
  rows,
  onToggle,
  onEvidenceClick,
}: {
  rows: RecheckRow[]
  onToggle: (index: number, checked: boolean) => void
  onEvidenceClick: (row: RecheckRow) => void
}) {
  const t = useT()
  if (rows.length === 0) return null
  const indexed = rows.map((r, i) => ({ r, i }))
  const disagree = indexed.filter(({ r }) => r.outcome.verdict === 'disagree')
  const rest = indexed.filter(({ r }) => r.outcome.verdict !== 'disagree')
  const agreed = rest.filter(({ r }) => r.outcome.verdict === 'agree').length
  const papers = new Set(rows.map((r) => r.paperId)).size
  return (
    <section className="ai-recheck">
      <strong>{t('ai.recheck.heading')}</strong>
      <p className="ai-note">{t('ai.recheck.explain')}</p>
      {disagree.length === 0 ? (
        <p className="ai-note">{t('ai.recheck.noneDisagree')}</p>
      ) : (
        <div className="ai-table-wrap">
          <table className="ai-table">
            <thead>
              <tr>
                <th scope="col" className="ai-col-check">
                  <span className="ai-sr-only">{t('ai.recheck.replace')}</span>
                </th>
                {papers > 1 && <th scope="col">{t('ai.table.paper')}</th>}
                <th scope="col">{t('ai.table.field')}</th>
                <th scope="col">{t('ai.table.current')}</th>
                <th scope="col">{t('ai.table.aiProposes')}</th>
                <th scope="col">{t('ai.table.reason')}</th>
                <th scope="col">{t('ai.table.evidence')}</th>
                <th scope="col" className="ai-col-conf">
                  {t('ai.table.confidence')}
                </th>
              </tr>
            </thead>
            <tbody>
              {disagree.map(({ r, i }) => {
                const label = pathLabel(r.outcome.path)
                return (
                  <tr key={`${r.paperId}-${r.outcome.path}-${i}`}>
                    <td className="ai-col-check">
                      <input
                        type="checkbox"
                        checked={r.checked}
                        onChange={(e) => onToggle(i, e.target.checked)}
                        aria-label={t('ai.recheck.replaceFor', { field: label })}
                      />
                    </td>
                    {papers > 1 && <td>{r.paperTitle}</td>}
                    <th scope="row" className="ai-field">
                      {label}
                    </th>
                    <td className="ai-value">
                      <ValueCell value={r.outcome.current} />
                    </td>
                    <td className="ai-value">
                      <ValueCell value={r.outcome.proposed ?? null} />
                    </td>
                    <td>{r.outcome.reason || <span className="ai-dash">—</span>}</td>
                    <td className="ai-evidence">
                      <button
                        type="button"
                        className="ai-evidence-link"
                        onClick={() => onEvidenceClick(r)}
                        title={t('ai.evidence.show')}
                      >
                        <q>{r.outcome.evidence}</q>
                      </button>
                    </td>
                    <td className="ai-col-conf">{confidenceLabel(r.outcome.confidence)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {rest.length > 0 && (
        <AiNotesList
          summaryText={t('ai.recheck.summary', {
            confirmed: tp('ai.recheck.confirmedCount', agreed),
            unsure: rest.length - agreed,
          })}
          items={rest.map(({ r, i }) => ({
            key: `${r.paperId}-${r.outcome.path}-${i}`,
            lead: `${papers > 1 ? `${r.paperTitle}: ` : ''}${pathLabel(r.outcome.path)}`,
            reason: `${r.outcome.verdict === 'agree' ? t('ai.recheck.verdictConfirmed') : t('ai.recheck.verdictUnsure')}${r.outcome.reason ? ` — ${r.outcome.reason}` : ''}`,
          }))}
        />
      )}
    </section>
  )
}

// [impl->req~llm-740~1]
/**
 * What the model did *not* give us, for one paper. The rejected list is
 * deliberately not hidden behind a soft word: it means the model said
 * something the app refused to write.
 */
function ReviewNotes({ notes }: { notes: PaperNotes }) {
  const t = useT()
  return (
    <>
      {notes.info?.map((m, i) => (
        <p key={i} className="ai-note">
          {notes.paperTitle}: {m}
        </p>
      ))}
      <AiNotesList
        summaryText={tp('ai.notes.skipped', notes.skipped.length, { title: notes.paperTitle })}
        items={notes.skipped.map((s, i) => ({ key: `${s.path}-${i}`, lead: pathLabel(s.path), reason: s.reason }))}
      />
      <AiNotesList
        summaryText={tp('ai.notes.rejected', notes.rejected.length, { title: notes.paperTitle })}
        items={notes.rejected.map((r, i) => ({ key: `${r.path}-${i}`, lead: pathLabel(r.path), reason: r.reason }))}
        rejected
        intro={<p className="ai-note">{t('ai.notes.rejectedNote')}</p>}
      />
    </>
  )
}
