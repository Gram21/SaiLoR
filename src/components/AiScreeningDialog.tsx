// [impl->req~llm-630~1]
// [impl->req~llm-640~1]
// [impl->req~llm-741~1]
// [impl->req~llm-750~1]
// [impl->req~scr-390~1]
import { useState } from 'react'
import {
  useAiScreeningStore,
  effectiveConfig,
  modelsFor,
  type ScreeningEngine,
  type ScreeningNote,
} from '../state/aiScreeningStore'
import { useAiStore, destinationNote, isLocalModel, startBlocker } from '../state/aiStore'
import { useStore } from '../state/store'
import { seatLabel } from '../model/project'
import { PROVIDERS } from '../llm/providers'
import { Spinner } from './Spinner'
import { AiPreviewNotice } from './AiPreviewNotice'
import { AiAllPapersConfirm, AiModelPickerRow, AiNotesList, AiRunUsage, modelOption } from './aiShared'
import { useT, t, tp, rich, type MessageKey, type PluralKey } from '../i18n'
import '../styles/ai.css'
import { Modal } from './Modal'

/**
 * The AI-assisted screening dialog: a view over `useAiScreeningStore`. Nothing
 * is sent until Start, nothing is written until Apply, and Exclude proposals
 * never start ticked (a wrongly excluded paper silently leaves the review).
 */

const ENGINE_INFO: Record<ScreeningEngine, MessageKey> = {
  prompt: 'ai.screening.engine.prompt',
  classify: 'ai.screening.engine.classify',
}

function allPapersWarning(count: number, local: boolean): string {
  return t('ai.screening.allWarning', {
    papers: tp('ai.papers.count', count),
    location: t(local ? 'ai.screening.stayLocal' : 'ai.screening.leaveLocal'),
  })
}

function toNoteItems(items: ScreeningNote[]) {
  return items.map((e, i) => ({ key: `${e.paperId}-${i}`, lead: e.paperTitle, reason: e.message }))
}

function ScreeningNotes({ summary, items }: { summary: PluralKey; items: ScreeningNote[] }) {
  return <AiNotesList summary={summary} items={toNoteItems(items)} rejected />
}

/** Outer shell mounts the inner dialog body only while open so hidden state never subscribes to store updates. */
export function AiScreeningDialog() {
  const open = useAiScreeningStore((s) => s.open)
  const hasScreening = useStore((s) => Boolean(s.project?.screening))
  if (!open || !hasScreening) return null
  return <AiScreeningDialogBody />
}

function AiScreeningDialogBody() {
  const t = useT()
  const phase = useAiScreeningStore((s) => s.phase)
  const engine = useAiScreeningStore((s) => s.engine)
  const selectedId = useAiScreeningStore((s) => s.selectedId)
  const allPapers = useAiScreeningStore((s) => s.allPapers)
  const candidates = useAiScreeningStore((s) => s.candidates)
  const currentUndecided = useAiScreeningStore((s) => s.currentUndecided)
  const targetSeat = useAiScreeningStore((s) => s.targetSeat)
  const concurrency = useAiScreeningStore((s) => s.concurrency)
  const threshold = useAiScreeningStore((s) => s.threshold)
  const startNotice = useAiScreeningStore((s) => s.startNotice)
  const retryNotice = useAiScreeningStore((s) => s.retryNotice)
  const done = useAiScreeningStore((s) => s.done)
  const total = useAiScreeningStore((s) => s.total)
  const rows = useAiScreeningStore((s) => s.rows)
  const errors = useAiScreeningStore((s) => s.errors)
  const skipped = useAiScreeningStore((s) => s.skipped)
  const infos = useAiScreeningStore((s) => s.infos)
  const usage = useAiScreeningStore((s) => s.usage)
  const cost = useAiScreeningStore((s) => s.cost)
  const applied = useAiScreeningStore((s) => s.applied)

  const closeDialog = useAiScreeningStore((s) => s.closeDialog)
  const setAllPapers = useAiScreeningStore((s) => s.setAllPapers)
  const setEngine = useAiScreeningStore((s) => s.setEngine)
  const selectConfig = useAiScreeningStore((s) => s.selectConfig)
  const setConcurrency = useAiScreeningStore((s) => s.setConcurrency)
  const setThreshold = useAiScreeningStore((s) => s.setThreshold)
  const run = useAiScreeningStore((s) => s.run)
  const cancel = useAiScreeningStore((s) => s.cancel)
  const setAllChecked = useAiScreeningStore((s) => s.setAllChecked)
  const toggleRow = useAiScreeningStore((s) => s.toggleRow)
  const apply = useAiScreeningStore((s) => s.apply)

  const configs = useAiStore((a) => a.configs)
  const project = useStore((a) => a.project)
  const currentPaperId = useStore((a) => a.currentPaperId)
  const [pendingAll, setPendingAll] = useState(false)

  if (!project?.screening) return null

  const pool = modelsFor(configs, engine)
  const selected = effectiveConfig(configs, engine, selectedId)
  const scopeCount = allPapers ? candidates.length : currentUndecided ? 1 : 0
  const currentPaper = project.papers.find((p) => p.id === currentPaperId)
  const checked = rows.filter((r) => r.checked).length
  const excludeCount = rows.filter((r) => r.proposal.decision === 'Exclude').length
  const blocker = selected && engine === 'prompt' ? startBlocker('prompt', selected) : null
  const openSettings = () => useAiStore.getState().setSettingsOpen(true)

  return (
    <Modal
      onClose={closeDialog}
      onEscape={() => {
        if (!useAiStore.getState().settingsOpen) closeDialog()
      }}
      className="ai-dialog"
      aria-label={t('ai.screening.dialogTitle')}
    >
      <div className="modal-head">
        <strong>{t('ai.screening.dialogTitle')}</strong>
        <button type="button" className="icon-btn" onClick={closeDialog} title={t('common.close')} aria-label={t('common.close')}>
          ×
        </button>
      </div>

      <div className="modal-body">
        <AiPreviewNotice />
        {phase === 'setup' && (
          <>
            <div className="ai-label">{t('ai.section.what')}</div>
            <p className="ai-scope">
              {allPapers
                ? rich('ai.screening.scopeAll', { papers: tp('ai.screening.undecided', candidates.length) })
                : rich('ai.screening.scopeCurrent', { title: currentPaper?.title ?? '—' })}
            </p>
            {!allPapers && !currentUndecided && (
              <p className="ai-note">{t('ai.screening.decided')}</p>
            )}
            <label className="ai-toggle-row">
              <input
                type="checkbox"
                checked={allPapers}
                onChange={(e) => (e.target.checked ? setPendingAll(true) : (setAllPapers(false), setPendingAll(false)))}
              />
              {t('ai.screening.allUndecided')}
            </label>
            {pendingAll && !allPapers && (
              <AiAllPapersConfirm
                warning={allPapersWarning(candidates.length, !!selected && isLocalModel(selected))}
                cancelLabel={t('ai.action.currentOnly')}
                confirmLabel={t('ai.screening.screenAll', { count: candidates.length })}
                confirmDisabled={candidates.length === 0}
                onCancel={() => setPendingAll(false)}
                onConfirm={() => {
                  setAllPapers(true)
                  setPendingAll(false)
                }}
              />
            )}
            {allPapers && <p className="ai-note">{allPapersWarning(candidates.length, !!selected && isLocalModel(selected))}</p>}
            <p className="ai-note">
              {t('ai.screening.noAbstract')}
            </p>

            <div className="ai-label" id="ais-engine-label">
              {t('ai.section.how')}
            </div>
            <div className="ai-mode-row" role="radiogroup" aria-labelledby="ais-engine-label">
              <label>
                <input type="radio" name="ais-engine" checked={engine === 'prompt'} onChange={() => setEngine('prompt')} />
                {t('ai.mode.prompt')}
              </label>
              <label
                title={
                  configs.some((c) => c.provider === 'systemone')
                    ? undefined
                    : t('ai.screening.classifyHint')
                }
              >
                <input
                  type="radio"
                  name="ais-engine"
                  checked={engine === 'classify'}
                  disabled={!configs.some((c) => c.provider === 'systemone')}
                  onChange={() => setEngine('classify')}
                />
                {t('ai.mode.classify')}
              </label>
            </div>
            <p className="ai-note">{t(ENGINE_INFO[engine])}</p>

            <div className="ai-label" id="ais-model-label">
              {t('ai.section.model')}
            </div>
            {pool.length === 0 ? (
              <div className="ai-empty-configs">
                <p>{t('ai.screening.noModel')}</p>
                <button type="button" className="primary" onClick={openSettings}>
                  {t('ai.action.setUp')}
                </button>
              </div>
            ) : (
              <AiModelPickerRow
                labelledBy="ais-model-label"
                value={selected?.id ?? null}
                options={pool.map(modelOption)}
                onChange={(id) => {
                  if (id) selectConfig(id)
                }}
                onOpenSettings={openSettings}
              />
            )}

            {targetSeat && project.reviewers > 1 && (
              <p className="ai-note">
                {rich('ai.screening.seat', { seat: seatLabel(project, targetSeat) })}
              </p>
            )}

            <p className="ai-consent">
              {selected ? (
                rich('ai.screening.consent', {
                  scope: t(allPapers ? 'ai.consent.scopeEach' : 'ai.consent.scopeThis'),
                  provider: PROVIDERS[selected.provider].label,
                  model: selected.model,
                  destination: destinationNote(selected),
                })
              ) : (
                t('ai.screening.nothingSent')
              )}
            </p>

            {blocker && <p className="ai-note ai-error">{blocker}</p>}

            <details className="ai-prompt">
              <summary>{t('ai.options.summary')}</summary>
              {allPapers && (
                <div className="ai-target-row">
                  <label htmlFor="ais-concurrency">{t('ai.concurrency.label')}</label>
                  <select
                    id="ais-concurrency"
                    value={concurrency}
                    onChange={(e) => setConcurrency(Number(e.target.value))}
                    title={t('ai.screening.concurrencyTitle')}
                  >
                    {[1, 2, 3, 4].map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="ai-target-row">
                <label htmlFor="ais-threshold">{t('ai.screening.threshold')}</label>
                <input
                  id="ais-threshold"
                  type="number"
                  min={0}
                  max={1}
                  step={0.05}
                  value={threshold}
                  onChange={(e) => {
                    const n = Number(e.target.value)
                    if (n >= 0 && n <= 1) setThreshold(n)
                  }}
                />
              </div>
            </details>

            <div className="ai-foot">
              <button type="button" onClick={closeDialog}>
                {t('common.close')}
              </button>
              <button
                type="button"
                className="primary"
                disabled={!selected || scopeCount === 0 || !!blocker}
                onClick={() => void run()}
                title={blocker ?? (!selected ? t('ai.screening.chooseModel') : scopeCount === 0 ? t('ai.screening.noUndecided') : t('ai.screening.sendRequests'))}
              >
                {t('ai.action.start')}
              </button>
            </div>
          </>
        )}

        {phase === 'running' && (
          <>
            <div className="ai-running" role="status">
              <Spinner />
              <span className="ai-phase">{startNotice ?? t('ai.screening.running')}</span>
            </div>
            <p className="ai-note">
              {t('ai.screening.progress', { done, total })}
            </p>
            {retryNotice && <p className="ai-note ai-retry">{retryNotice}</p>}
            <div className="ai-foot">
              <button type="button" onClick={cancel} title={t('ai.screening.cancelTitle')}>
                {t('common.cancel')}
              </button>
            </div>
          </>
        )}

        {phase === 'review' && (
          <>
            <ScreeningNotes summary="ai.runErrors.failed" items={errors} />
            <ScreeningNotes summary="ai.screening.skipped" items={skipped} />
            <ScreeningNotes summary="ai.screening.withNotes" items={infos} />
            {rows.length === 0 ? (
              <>
                <p>{t('ai.screening.noDecisions')}</p>
                <div className="ai-foot">
                  <button type="button" className="primary" onClick={closeDialog}>
                    {t('common.close')}
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="ai-note">{t('ai.screening.explain', { threshold })}</p>
                <div className="ai-review-head">
                  <div className="ai-select-all">
                    <button type="button" onClick={() => setAllChecked(true)}>
                      {t('ai.action.selectAll')}
                    </button>
                    <button type="button" onClick={() => setAllChecked(false)}>
                      {t('ai.action.selectNone')}
                    </button>
                  </div>
                  <span className="ai-count">
                    {t('ai.screening.excludeCount', { checked, total: rows.length, excluded: excludeCount })}
                  </span>
                </div>
                <div className="ai-table-wrap">
                  <table className="ai-table">
                    <thead>
                      <tr>
                        <th scope="col" className="ai-col-check">
                          <span className="ai-sr-only">{t('common.apply')}</span>
                        </th>
                        <th scope="col">{t('ai.table.paper')}</th>
                        <th scope="col">{t('ai.screening.proposed')}</th>
                        <th scope="col">{t('ai.screening.justification')}</th>
                        <th scope="col">{t('ai.screening.engine')}</th>
                        <th scope="col" className="ai-col-conf">
                          {t('ai.table.confidence')}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r) => (
                        <tr key={r.paperId}>
                          <td className="ai-col-check">
                            <input
                              type="checkbox"
                              checked={r.checked}
                              onChange={() => toggleRow(r.paperId)}
                              aria-label={t('ai.screening.applyFor', { decision: r.proposal.decision, paper: r.paperTitle })}
                            />
                          </td>
                          <td>{r.paperTitle}</td>
                          <td>
                            <strong className={r.proposal.decision === 'Exclude' ? 'ai-screen-exclude' : undefined}>
                              {r.proposal.decision}
                            </strong>
                            {r.proposal.reason && <div className="ai-note">{r.proposal.reason}</div>}
                          </td>
                          <td>
                            {r.proposal.justification && <div>{r.proposal.justification}</div>}
                            {r.proposal.evidence && (
                              <div className="ai-evidence">
                                <q>{r.proposal.evidence}</q>
                              </div>
                            )}
                          </td>
                          <td>{t(r.engine === 'classify' ? 'ai.mode.classify' : 'ai.mode.prompt')}</td>
                          <td className="ai-col-conf">
                            {r.proposal.confidence === null ? '—' : r.proposal.confidence.toFixed(2)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {usage.calls > 0 && (
                  <AiRunUsage
                    calls={usage.calls}
                    inputTokens={usage.inputTokens}
                    outputTokens={usage.outputTokens}
                    cost={cost}
                  />
                )}
                <div className="ai-foot">
                  <button type="button" onClick={closeDialog} title={t('ai.review.discardTitle')}>
                    {t('ai.action.discard')}
                  </button>
                  <button
                    type="button"
                    className="primary"
                    disabled={checked === 0}
                    onClick={apply}
                    title={checked === 0 ? t('ai.review.applyNone') : tp('ai.screening.applyCount', checked)}
                  >
                    {t('ai.review.applyButton', { count: checked })}
                  </button>
                </div>
              </>
            )}
          </>
        )}

        {phase === 'applied' && applied && (
          <>
            <p>
              {tp('ai.screening.recorded', applied.written)}
              {applied.skipped > 0 && ` ${t('ai.screening.notWritten', { count: applied.skipped })}`}
            </p>
            <p className="ai-note">{t('ai.screening.undoOne')}</p>
            <div className="ai-foot">
              <button type="button" className="primary" onClick={closeDialog}>
                {t('common.close')}
              </button>
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}
