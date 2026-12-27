// [impl->req~llm-670~1]
// [impl->req~llm-680~1]
// [impl->req~llm-741~1]
// [impl->req~llm-742~1]
// [impl->req~llm-750~1]
// [impl->req~llm-390~1]
// [impl->req~llm-420~1]
// [impl->req~llm-440~1]
// [impl->req~llm-450~1]
// [impl->req~llm-480~1]
// [impl->req~llm-490~1]
// [impl->req~llm-500~1]
// [impl->req~llm-510~1]
// [impl->req~llm-540~1]
// [impl->req~llm-550~1]
// [impl->req~llm-560~1]
// [impl->req~llm-743~1]
import { useEffect, useMemo, useState } from 'react'
import {
  useAiStore,
  buildFewShotForPaper,
  fewShotCandidates,
  agentContextReason,
  startBlocker,
} from '../state/aiStore'
import { useStore } from '../state/store'
import { getPlatform } from '../platform'
import { aiSeatId } from '../model/project'
import { PROVIDERS } from '../llm/providers'
import { planSystemOneRequests } from '../llm/systemone'
import { AiPreviewNotice } from './AiPreviewNotice'
import { useT } from '../i18n'
import '../styles/ai.css'
import { Modal } from './Modal'
import { estimateLine, paperOrderOf, trimHint } from './aiDialogHelpers'
import { AiSetupPhase } from './AiSetupPhase'
import { AiRunningPhase } from './AiRunningPhase'
import { AiReviewPhase } from './AiReviewPhase'
import { AiAppliedPhase, AiErrorPhase } from './AiAppliedErrorPhase'

/**
 * The AI-assisted annotation dialog: a view over `useAiStore`, which owns the
 * whole flow. Nothing here talks to the project — the reviewer ticks the rows
 * they accept and `apply()` writes them in one undo step.
 *
 * The shape of the screen follows the store's `phase`, and the invariant that
 * matters is: **nothing is sent until Start, nothing is written until Apply.**
 */
export function AiDialog() {
  const t = useT()
  const open = useAiStore((s) => s.open)
  const minimized = useAiStore((s) => s.minimized)
  const configs = useAiStore((s) => s.configs)
  const selectedId = useAiStore((s) => s.selectedId)
  const mode = useAiStore((s) => s.mode)
  const allPapers = useAiStore((s) => s.allPapers)
  const candidates = useAiStore((s) => s.candidates)
  const judgeSelectedId = useAiStore((s) => s.judgeSelectedId)
  const crossCheckId = useAiStore((s) => s.crossCheckId)
  const confidenceThreshold = useAiStore((s) => s.confidenceThreshold)
  const spendCap = useAiStore((s) => s.spendCap)
  const spentSoFar = useAiStore((s) => s.spentSoFar)
  const spendCapHit = useAiStore((s) => s.spendCapHit)
  const retryNotice = useAiStore((s) => s.retryNotice)
  const fewShot = useAiStore((s) => s.fewShot)
  const fewShotCount = useAiStore((s) => s.fewShotCount)
  const fewShotAvailable = useAiStore((s) => s.fewShotAvailable)
  const pageCounts = useAiStore((s) => s.pageCounts)
  const pageCountsLoading = useAiStore((s) => s.pageCountsLoading)
  const currentPaperHasPdf = useAiStore((s) => s.currentPaperHasPdf)
  const phase = useAiStore((s) => s.phase)
  const error = useAiStore((s) => s.error)
  const elapsed = useAiStore((s) => s.elapsed)
  const targets = useAiStore((s) => s.targets)
  const rows = useAiStore((s) => s.rows)
  const notes = useAiStore((s) => s.notes)
  const applied = useAiStore((s) => s.applied)
  const scanned = useAiStore((s) => s.scanned)
  const batchDone = useAiStore((s) => s.batchDone)
  const batchTotal = useAiStore((s) => s.batchTotal)
  const inFlightPapers = useAiStore((s) => s.inFlightPapers)
  const skippedPapers = useAiStore((s) => s.skippedPapers)
  const concurrency = useAiStore((s) => s.concurrency)
  const resumeAvailable = useAiStore((s) => s.resumeAvailable)
  const agentEvents = useAiStore((s) => s.agentEvents)
  const runErrors = useAiStore((s) => s.errors)
  const usage = useAiStore((s) => s.usage)
  const recheck = useAiStore((s) => s.recheck)
  const answeredCount = useAiStore((s) => s.answeredCount)
  const webSearch = useAiStore((s) => s.webSearch)
  const saveFeedback = useAiStore((s) => s.saveFeedback)
  const feedbackResult = useAiStore((s) => s.feedbackResult)
  const recheckRows = useAiStore((s) => s.recheckRows)
  const webSearchesByPaper = useAiStore((s) => s.webSearchesByPaper)

  const closeDialog = useAiStore((s) => s.closeDialog)
  const setMinimized = useAiStore((s) => s.setMinimized)
  const setSettingsOpen = useAiStore((s) => s.setSettingsOpen)
  const selectConfig = useAiStore((s) => s.selectConfig)
  const setMode = useAiStore((s) => s.setMode)
  const setAllPapers = useAiStore((s) => s.setAllPapers)
  const selectJudge = useAiStore((s) => s.selectJudge)
  const selectCrossCheck = useAiStore((s) => s.selectCrossCheck)
  const setConfidenceThreshold = useAiStore((s) => s.setConfidenceThreshold)
  const setSpendCap = useAiStore((s) => s.setSpendCap)
  const setFewShot = useAiStore((s) => s.setFewShot)
  const setFewShotCount = useAiStore((s) => s.setFewShotCount)
  const setRecheck = useAiStore((s) => s.setRecheck)
  const setWebSearch = useAiStore((s) => s.setWebSearch)
  const setSaveFeedback = useAiStore((s) => s.setSaveFeedback)
  const toggleRecheckRow = useAiStore((s) => s.toggleRecheckRow)
  const ensurePageCounts = useAiStore((s) => s.ensurePageCounts)
  const run = useAiStore((s) => s.run)
  const resumeBatch = useAiStore((s) => s.resumeBatch)
  const setConcurrency = useAiStore((s) => s.setConcurrency)
  const discardBatch = useAiStore((s) => s.discardBatch)
  const dismissResume = useAiStore((s) => s.dismissResume)
  const cancel = useAiStore((s) => s.cancel)
  const skipPaper = useAiStore((s) => s.skipPaper)
  const toggleRow = useAiStore((s) => s.toggleRow)
  const setAllRows = useAiStore((s) => s.setAllRows)
  const editRow = useAiStore((s) => s.editRow)
  const apply = useAiStore((s) => s.apply)

  const project = useStore((s) => s.project)
  const currentPaper = useStore((s) => s.project?.papers.find((p) => p.id === s.currentPaperId))
  const currentPaperId = useStore((s) => s.currentPaperId)
  const currentReviewer = useStore((s) => s.currentReviewer)
  const selectPaper = useStore((s) => s.selectPaper)
  const requestPdfFind = useStore((s) => s.requestPdfFind)
  const saveHandle = useStore((s) => s.saveHandle)

  // [impl->req~llm-460~1]
  /** Clicking a paper-sourced evidence quote: switch to that paper if needed,
   *  ask `PdfViewer` to find+highlight it, and peek at the PDF (see `minimized`). */
  const jumpToEvidence = (paperId: string, quote: string) => {
    if (paperId !== currentPaperId) selectPaper(paperId)
    requestPdfFind(paperId, quote)
    setMinimized(true)
  }

  // The one-time consequences warning is local UI state: it is shown between
  // ticking the toggle and confirming, and never persisted.
  const [pendingAllPapers, setPendingAllPapers] = useState(false)

  // "Show only rows that need attention" — local UI state, reset per run like
  // the review table itself would be (never persisted, never sent anywhere).
  const [attentionOnly, setAttentionOnly] = useState(false)
  useEffect(() => {
    if (phase !== 'review') setAttentionOnly(false)
  }, [phase])

  useEffect(() => {
    if (phase !== 'setup') setPendingAllPapers(false)
  }, [phase])

  // The cost estimate's page counts, fetched lazily and cached by the store —
  // recomputed whenever the scope (single paper vs. all papers, or which
  // papers) changes. Never blocks Start: the estimate just says "Estimating…"
  // until these land.
  const scopePaperIds = useMemo(
    () => (allPapers ? candidates.map((c) => c.id) : currentPaper ? [currentPaper.id] : []),
    [allPapers, candidates, currentPaper],
  )
  useEffect(() => {
    if (!open || phase !== 'setup' || scopePaperIds.length === 0) return
    void ensurePageCounts(scopePaperIds)
  }, [open, phase, scopePaperIds, ensurePageCounts])

  const selected = useMemo(() => configs.find((c) => c.id === selectedId) ?? null, [configs, selectedId])

  // Classify: what the model can take of the current paper's fields (a stand-in for every paper).
  // Gated on `open && phase === 'setup'` so running timer ticks don't re-plan every second.
  const s1Plan = useMemo(
    () =>
      open && phase === 'setup' && mode === 'classify' && selected?.provider === 'systemone' && currentPaper && targets.length > 0
        ? planSystemOneRequests(selected, currentPaper, '', targets)
        : null,
    [open, phase, mode, selected, currentPaper, targets],
  )

  // Representative estimate only (the current paper's block, like `targets`
  // above) — every paper in all-papers mode gets its own, similarly sized one.
  // Gated on `open && phase === 'setup'` so running timer ticks skip rebuilding few-shot blocks.
  const fewShotBlock = useMemo(
    () =>
      open && phase === 'setup' && fewShot && project && currentPaperId
        ? buildFewShotForPaper(project.schema, fewShotCandidates(project, currentReviewer), fewShotCount, currentPaperId)
        : null,
    [open, phase, fewShot, project, currentReviewer, fewShotCount, currentPaperId],
  )

  const paperOrder = useMemo(() => paperOrderOf(rows), [rows])

  if (!open) return null

  if (minimized) {
    return (
      <button
        type="button"
        className="ai-peek-back"
        onClick={() => setMinimized(false)}
        title={t('ai.peek.reopenTitle')}
      >
        {t('ai.peek.back')}
      </button>
    )
  }

  // The judge target actually in play: null both means "not agent mode" and
  // "same as agent" — `judgeSelectedId` is the only thing that distinguishes
  // those, and callers that care (the consent line, the estimate) already
  // have `mode` to tell them apart.
  const judgeCfg = judgeSelectedId ? configs.find((c) => c.id === judgeSelectedId) ?? null : null
  const crossCheckCfg = crossCheckId ? configs.find((c) => c.id === crossCheckId) ?? null : null
  const systemOneConfigs = configs.filter((c) => c.provider === 'systemone')
  const chatConfigs = configs.filter((c) => c.provider !== 'systemone')
  const annotatorConfigs = mode === 'classify' ? systemOneConfigs : chatConfigs
  const running = phase === 'reading' || phase === 'starting' || phase === 'calling' || phase === 'parsing'
  const canStartSingle =
    !!currentPaper && currentPaperHasPdf && (targets.length > 0 || (recheck && answeredCount > 0))
  const webSearchSupported = !!selected && PROVIDERS[selected.provider].supportsWebSearch
  const webSearchOn = mode === 'agent' && webSearch && webSearchSupported
  const feedbackPossible = getPlatform().kind !== 'browser' && !!saveHandle?.path
  const totalWebSearches = Object.values(webSearchesByPaper).reduce((n, c) => n + c, 0)
  const canStartAll = candidates.length > 0
  const notHandled = new Map((s1Plan?.notHandled ?? []).map((n) => [n.path, n.reason]))
  const blocker = selected ? (startBlocker(mode, selected, judgeCfg) ?? s1Plan?.error ?? null) : null
  const canStart = (allPapers ? canStartAll : canStartSingle) && !blocker
  const agentReason = selected ? agentContextReason(selected) : null
  const fewShotTokens = fewShotBlock ? Math.ceil(fewShotBlock.block.length / 4) : 0

  const pagesKnown = scopePaperIds.length > 0 && scopePaperIds.every((id) => pageCounts[id] !== undefined)
  const estimateText =
    phase !== 'setup' || !selected
      ? null
      : pagesKnown
        ? estimateLine(
            mode,
            selected,
            judgeCfg,
            scopePaperIds.map((id) => pageCounts[id]),
            targets.length,
            fewShotTokens,
            webSearchOn,
            recheck ? answeredCount : 0,
            { requests: Math.max(1, s1Plan?.requests.length ?? 1), approx: allPapers },
          )
        : scopePaperIds.some((id) => pageCountsLoading[id])
          ? t('ai.estimate.pending')
          : null
  const trimText =
    phase === 'setup' && selected && currentPaper
      ? trimHint(selected, mode, pageCounts[currentPaper.id], fewShotTokens)
      : null
  // Both targets priced — costs can be split accurately; the cap only makes
  // sense once it can be compared to something.
  const capKnown =
    !!selected &&
    selected.inputPrice !== undefined &&
    selected.outputPrice !== undefined &&
    // Only agent mode prices a second (judge) target — classify has none,
    // and cross-check is optional, so neither blocks the cap on its price.
    (mode !== 'agent' ||
      ((judgeCfg ?? selected).inputPrice !== undefined && (judgeCfg ?? selected).outputPrice !== undefined))

  const aiSeat = project ? aiSeatId(project) : null

  const gearButton = (
    <button
      type="button"
      className="icon-btn"
      onClick={() => setSettingsOpen(true)}
      title={t('ai.models.title')}
      aria-label={t('ai.models.title')}
    >
      ⚙
    </button>
  )

  function onToggleAllPapers(checked: boolean) {
    if (checked) setPendingAllPapers(true)
    else {
      setAllPapers(false)
      setPendingAllPapers(false)
    }
  }

  return (
    <Modal
      onClose={closeDialog}
      onEscape={() => {
        if (!useAiStore.getState().settingsOpen) closeDialog()
      }}
      className="ai-dialog"
      aria-label={t('ai.dialog.title')}
    >
      <div className="modal-head">
        <strong>{t('ai.dialog.title')}</strong>
        <button
          type="button"
          className="icon-btn"
          onClick={closeDialog}
          title={t('common.close')}
          aria-label={t('common.close')}
        >
          ×
        </button>
      </div>

      <div className="modal-body">
        <AiPreviewNotice />
        {phase === 'setup' && (
          <AiSetupPhase
            project={project}
            currentPaper={currentPaper}
            currentPaperHasPdf={currentPaperHasPdf}
            aiSeat={aiSeat}
            resumeAvailable={resumeAvailable}
            configs={configs}
            selectedId={selectedId}
            selected={selected}
            judgeSelectedId={judgeSelectedId}
            judgeCfg={judgeCfg}
            crossCheckId={crossCheckId}
            crossCheckCfg={crossCheckCfg}
            annotatorConfigs={annotatorConfigs}
            chatConfigs={chatConfigs}
            systemOneConfigs={systemOneConfigs}
            mode={mode}
            allPapers={allPapers}
            pendingAllPapers={pendingAllPapers}
            candidates={candidates}
            targets={targets}
            notHandled={notHandled}
            agentReason={agentReason}
            blocker={blocker}
            canStart={canStart}
            estimateText={estimateText}
            trimText={trimText}
            capKnown={capKnown}
            fewShot={fewShot}
            fewShotCount={fewShotCount}
            fewShotAvailable={fewShotAvailable}
            recheck={recheck}
            answeredCount={answeredCount}
            webSearchOn={webSearchOn}
            webSearchSupported={webSearchSupported}
            saveFeedback={saveFeedback}
            feedbackPossible={feedbackPossible}
            concurrency={concurrency}
            spendCap={spendCap}
            confidenceThreshold={confidenceThreshold}
            onDismissResume={dismissResume}
            onResumeBatch={() => void resumeBatch()}
            onOpenSettings={() => setSettingsOpen(true)}
            onToggleAllPapers={onToggleAllPapers}
            onCancelAllPapers={() => setPendingAllPapers(false)}
            onConfirmAllPapers={() => {
              setAllPapers(true)
              setPendingAllPapers(false)
            }}
            onSetMode={setMode}
            onSelectConfig={selectConfig}
            onSelectJudge={selectJudge}
            onSelectCrossCheck={selectCrossCheck}
            onSetFewShot={setFewShot}
            onSetFewShotCount={setFewShotCount}
            onSetRecheck={setRecheck}
            onSetWebSearch={setWebSearch}
            onSetSaveFeedback={setSaveFeedback}
            onSetConcurrency={setConcurrency}
            onSetSpendCap={setSpendCap}
            onSetConfidenceThreshold={setConfidenceThreshold}
            onClose={closeDialog}
            onStart={() => void run()}
          />
        )}

        {running && (
          <AiRunningPhase
            phase={phase}
            selected={selected}
            elapsed={elapsed}
            batchDone={batchDone}
            batchTotal={batchTotal}
            capKnown={capKnown}
            spentSoFar={spentSoFar}
            inFlightPapers={inFlightPapers}
            retryNotice={retryNotice}
            mode={mode}
            agentEvents={agentEvents}
            onSkipPaper={skipPaper}
            onCancel={cancel}
          />
        )}

        {phase === 'review' && (
          <AiReviewPhase
            allPapers={allPapers}
            batchDone={batchDone}
            batchTotal={batchTotal}
            skippedPapers={skippedPapers}
            rows={rows}
            paperOrder={paperOrder}
            recheckRows={recheckRows}
            runErrors={runErrors}
            notes={notes}
            mode={mode}
            schema={project?.schema ?? []}
            attentionOnly={attentionOnly}
            spendCapHit={spendCapHit}
            spentSoFar={spentSoFar}
            capKnown={capKnown}
            usage={usage}
            totalWebSearches={totalWebSearches}
            onSetAttentionOnly={setAttentionOnly}
            onResumeBatch={() => void resumeBatch()}
            onSetAllRows={setAllRows}
            onToggleRow={toggleRow}
            onEditRow={editRow}
            onToggleRecheckRow={toggleRecheckRow}
            onJumpToEvidence={jumpToEvidence}
            onClose={closeDialog}
            onDiscard={discardBatch}
            onApply={apply}
          />
        )}

        {phase === 'applied' && applied && (
          <AiAppliedPhase applied={applied} feedbackResult={feedbackResult} onClose={closeDialog} />
        )}

        {phase === 'error' && (
          <AiErrorPhase
            error={error}
            scanned={scanned}
            canRetry={!!selected && canStart}
            settingsButton={gearButton}
            onClose={closeDialog}
            onRetry={() => void run()}
          />
        )}
      </div>
    </Modal>
  )
}
