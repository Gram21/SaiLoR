import {
  destinationNote,
  isLocalModel,
  type AiMode,
  type useAiStore,
} from '../state/aiStore'
import { getPlatform } from '../platform'
import { seatLabel, type Paper, type Project } from '../model/project'
import { PROVIDERS } from '../llm/providers'
import { WEB_SEARCH_NOTE } from '../llm/cost'
import { systemOneEligible } from '../llm/systemone'
import type { LlmConfig } from '../llm/types'
import type { FieldTarget } from '../llm/fields'
import { AiAllPapersConfirm, AiModelPickerRow, modelOption } from './aiShared'
import { allPapersWarning, deliveryOf, MODE_INFO, pathLabel, priceHint } from './aiDialogHelpers'
import { useT, tp, rich, getLanguage } from '../i18n'

type AiState = ReturnType<typeof useAiStore.getState>

interface AiSetupPhaseProps {
  project: Project | null
  currentPaper: Paper | undefined
  currentPaperHasPdf: boolean
  aiSeat: string | null
  resumeAvailable: AiState['resumeAvailable']
  configs: LlmConfig[]
  selectedId: string | null
  selected: LlmConfig | null
  judgeSelectedId: string | null
  judgeCfg: LlmConfig | null
  crossCheckId: string | null
  crossCheckCfg: LlmConfig | null
  annotatorConfigs: LlmConfig[]
  chatConfigs: LlmConfig[]
  systemOneConfigs: LlmConfig[]
  mode: AiMode
  allPapers: boolean
  pendingAllPapers: boolean
  candidates: AiState['candidates']
  targets: FieldTarget[]
  notHandled: Map<string, string>
  agentReason: string | null
  blocker: string | null
  canStart: boolean
  estimateText: string | null
  trimText: string | null
  capKnown: boolean
  fewShot: boolean
  fewShotCount: number
  fewShotAvailable: number
  recheck: boolean
  answeredCount: number
  webSearchOn: boolean
  webSearchSupported: boolean
  saveFeedback: boolean
  feedbackPossible: boolean
  concurrency: number
  spendCap: number | null
  confidenceThreshold: number
  onDismissResume: () => void
  onResumeBatch: () => void
  onOpenSettings: () => void
  onToggleAllPapers: (checked: boolean) => void
  onCancelAllPapers: () => void
  onConfirmAllPapers: () => void
  onSetMode: (mode: AiMode) => void
  onSelectConfig: (id: string) => void
  onSelectJudge: (id: string | null) => void
  onSelectCrossCheck: (id: string | null) => void
  onSetFewShot: (v: boolean) => void
  onSetFewShotCount: (n: number) => void
  onSetRecheck: (v: boolean) => void
  onSetWebSearch: (v: boolean) => void
  onSetSaveFeedback: (v: boolean) => void
  onSetConcurrency: (n: number) => void
  onSetSpendCap: (cap: number | null) => void
  onSetConfidenceThreshold: (n: number) => void
  onClose: () => void
  onStart: () => void
}

/** Setup phase of `AiDialog`: scope, mode, models, consent, cost estimate, and options. */
export function AiSetupPhase(props: AiSetupPhaseProps) {
  const t = useT()
  const {
    project,
    currentPaper,
    currentPaperHasPdf,
    aiSeat,
    resumeAvailable,
    configs,
    selectedId,
    selected,
    judgeSelectedId,
    judgeCfg,
    crossCheckId,
    crossCheckCfg,
    annotatorConfigs,
    chatConfigs,
    systemOneConfigs,
    mode,
    allPapers,
    pendingAllPapers,
    candidates,
    targets,
    notHandled,
    agentReason,
    blocker,
    canStart,
    estimateText,
    trimText,
    capKnown,
    fewShot,
    fewShotCount,
    fewShotAvailable,
    recheck,
    answeredCount,
    webSearchOn,
    webSearchSupported,
    saveFeedback,
    feedbackPossible,
    concurrency,
    spendCap,
    confidenceThreshold,
    onDismissResume,
    onResumeBatch,
    onOpenSettings,
    onToggleAllPapers,
    onCancelAllPapers,
    onConfirmAllPapers,
    onSetMode,
    onSelectConfig,
    onSelectJudge,
    onSelectCrossCheck,
    onSetFewShot,
    onSetFewShotCount,
    onSetRecheck,
    onSetWebSearch,
    onSetSaveFeedback,
    onSetConcurrency,
    onSetSpendCap,
    onSetConfidenceThreshold,
    onClose,
    onStart,
  } = props

  return (
    <>
      {resumeAvailable && (
        <div className="ai-confirm">
          <p className="ai-note">
            {t('ai.resume.stopped', {
              done: resumeAvailable.doneIds.length,
              total: resumeAvailable.allPaperIds.length,
              date: new Date(resumeAvailable.startedAt).toLocaleString(getLanguage()),
            })}
          </p>
          <div className="ai-foot">
            <button type="button" onClick={onDismissResume} title={t('ai.resume.discardTitle')}>
              {t('ai.action.discard')}
            </button>
            <button type="button" className="primary" onClick={onResumeBatch} title={t('ai.resume.resumeTitle')}>
              {t('ai.action.resume')}
            </button>
          </div>
        </div>
      )}

      {configs.length === 0 && (
        <div className="ai-empty-configs">
          <p>{t('ai.empty.noModel')}</p>
          <button type="button" className="primary" onClick={onOpenSettings} title={t('ai.empty.setUpTitle')}>
            {t('ai.action.setUp')}
          </button>
        </div>
      )}

      {/* What: scope (current paper vs. all papers) and which fields will be asked. */}
      <div className="ai-label" id="ai-what-label">
        {t('ai.section.what')}
      </div>
      <p className="ai-scope">
        {allPapers
          ? rich('ai.scope.all', { papers: tp('ai.papers.count', candidates.length) })
          : rich('ai.scope.current', { title: currentPaper?.title ?? '—' })}
      </p>
      {!allPapers && currentPaper && !currentPaperHasPdf && (
        <p className="ai-note">{t('ai.scope.noPdf')}</p>
      )}

      <label className="ai-toggle-row">
        <input
          type="checkbox"
          checked={allPapers}
          onChange={(e) => onToggleAllPapers(e.target.checked)}
        />
        {t('ai.toggle.allPapers')}
      </label>

      {pendingAllPapers && !allPapers && (
        <AiAllPapersConfirm
          warning={allPapersWarning(mode, candidates.length, recheck, !!selected && isLocalModel(selected))}
          cancelLabel={t('ai.action.currentOnly')}
          cancelTitle={t('ai.allPapers.keepCurrentTitle')}
          confirmLabel={t('ai.allPapers.annotateAll', { count: candidates.length })}
          confirmTitle={t('ai.allPapers.enableTitle')}
          confirmDisabled={candidates.length === 0}
          onCancel={onCancelAllPapers}
          onConfirm={onConfirmAllPapers}
        />
      )}
      {allPapers && (
        <p className="ai-note">
          {allPapersWarning(mode, candidates.length, recheck, !!selected && isLocalModel(selected))}
        </p>
      )}

      <p className="ai-targets">
        {targets.length === 0
          ? recheck && answeredCount > 0
            ? t('ai.targets.onlyRecheck')
            : t('ai.targets.none')
          : tp('ai.targets.count', targets.length)}
      </p>

      {targets.length > 0 && (
        <details className="ai-prompt">
          <summary>{t('ai.targets.summary', { count: targets.length })}</summary>
          <p className="ai-note">
            {t('ai.targets.note')}
            {allPapers && ` ${t('ai.targets.allPapersNote')}`}
          </p>
          <ul className="ai-field-list">
            {targets.map((target) => (
              <li key={target.path}>
                <span className="ai-field-path">{pathLabel(target.path)}</span>
                <span className="ai-field-type">{target.def.type}</span>
                {target.def.options && target.def.options.length > 0 && (
                  <span className="ai-field-options">
                    {t('ai.targets.oneOf', { options: target.def.options.join(' · ') })}
                  </span>
                )}
                {mode === 'classify' && !systemOneEligible(target) && (
                  <span className="ai-note-reason">{t('ai.classify.notHandled')}</span>
                )}
                {notHandled.has(target.path) && (
                  <span className="ai-note-reason">
                    {t('ai.targets.notHandledBy', {
                      model: selected?.model ?? '',
                      reason: notHandled.get(target.path) ?? '',
                    })}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}

      {/* How: prompt / agent / classify. */}
      <div className="ai-label" id="ai-mode-label">
        {t('ai.section.how')}
      </div>
      <div className="ai-mode-row" role="radiogroup" aria-labelledby="ai-mode-label">
        <label>
          <input type="radio" name="ai-mode" checked={mode === 'prompt'} onChange={() => onSetMode('prompt')} />
          {t('ai.mode.prompt')}
        </label>
        <label title={agentReason ?? undefined}>
          <input
            type="radio"
            name="ai-mode"
            checked={mode === 'agent'}
            disabled={!!agentReason}
            onChange={() => onSetMode('agent')}
          />
          {t('ai.mode.agent')}
        </label>
        <label title={systemOneConfigs.length === 0 ? t('ai.mode.classifyHint') : undefined}>
          <input
            type="radio"
            name="ai-mode"
            checked={mode === 'classify'}
            disabled={systemOneConfigs.length === 0}
            onChange={() => onSetMode('classify')}
          />
          {t('ai.mode.classify')}
        </label>
      </div>
      <p className="ai-note">{t(MODE_INFO[mode])}</p>

      {/* Models: assign a library model to each role. */}
      <div className="ai-label" id="ai-models-label">
        {t('ai.section.models')}
      </div>

      <div className="ai-label" id="ai-annotator-label">
        {t('ai.section.annotator')}
      </div>
      <AiModelPickerRow
        labelledBy="ai-annotator-label"
        value={selectedId}
        options={annotatorConfigs.map(modelOption)}
        onChange={(id) => {
          if (id) onSelectConfig(id)
        }}
        onOpenSettings={onOpenSettings}
      />
      {priceHint(selected) && <p className="ai-note">{t('ai.price.none')}</p>}

      {mode === 'agent' && (
        <>
          <div className="ai-label" id="ai-judge-label">
            {t('ai.section.judge')}
          </div>
          <AiModelPickerRow
            labelledBy="ai-judge-label"
            value={judgeSelectedId ?? ''}
            options={[
              {
                id: '',
                label: selected ? t('ai.judge.sameAsNamed', { name: selected.name }) : t('ai.judge.sameAs'),
              },
              ...chatConfigs.map(modelOption),
            ]}
            onChange={(id) => onSelectJudge(id || null)}
          />
          <p className="ai-note">{t('ai.judge.note')}</p>
          {priceHint(judgeCfg) && <p className="ai-note">{t('ai.price.none')}</p>}
        </>
      )}

      {mode !== 'classify' && systemOneConfigs.length > 0 && (
        <>
          <div className="ai-label" id="ai-crosscheck-label">
            {t('ai.section.crossCheck')}
          </div>
          <AiModelPickerRow
            labelledBy="ai-crosscheck-label"
            value={crossCheckId ?? ''}
            options={[{ id: '', label: t('ai.crossCheck.none') }, ...systemOneConfigs.map(modelOption)]}
            onChange={(id) => onSelectCrossCheck(id || null)}
          />
          <p className="ai-note">{t('ai.crossCheck.note')}</p>
          {priceHint(crossCheckCfg) && <p className="ai-note">{t('ai.price.none')}</p>}
        </>
      )}

      {aiSeat && project && (
        <p className="ai-note">{rich('ai.seat.note', { seat: seatLabel(project, aiSeat) })}</p>
      )}

      <p className="ai-consent">
        {selected ? (
          <>
            {rich(
              mode === 'classify'
                ? 'ai.consent.classify'
                : deliveryOf(selected) === 'pdf'
                  ? allPapers
                    ? 'ai.consent.pdfEach'
                    : 'ai.consent.pdfThis'
                  : 'ai.consent.text',
              {
                scope: t(allPapers ? 'ai.consent.scopeEach' : 'ai.consent.scopeThis'),
                provider: PROVIDERS[selected.provider].label,
                model: selected.model,
                destination: destinationNote(selected),
              },
            )}
            {mode === 'agent' && ` ${t('ai.consent.agentSearch')}`}
            {mode === 'agent' &&
              judgeCfg &&
              judgeCfg.provider !== selected.provider &&
              ` ${t('ai.consent.judge', { provider: PROVIDERS[judgeCfg.provider].label, model: judgeCfg.model })}`}
            {webSearchOn &&
              ` ${t('ai.consent.webSearch', { provider: PROVIDERS[selected.provider].label })}`}
            {mode !== 'classify' &&
              crossCheckCfg &&
              ` ${t('ai.consent.crossCheck', { provider: PROVIDERS[crossCheckCfg.provider].label, model: crossCheckCfg.model })}`}
            {mode !== 'classify' &&
              fewShot &&
              fewShotAvailable > 0 &&
              ` ${t('ai.consent.fewShot', { count: Math.min(fewShotCount, fewShotAvailable) })}`}
          </>
        ) : (
          t('ai.consent.nothingSent')
        )}
      </p>

      {estimateText && <p className="ai-note ai-estimate">{estimateText}</p>}
      {trimText && <p className="ai-note">{trimText}</p>}
      {blocker && <p className="ai-note ai-error">{blocker}</p>}

      {/* Options: everything a run doesn't strictly need to choose. */}
      <details className="ai-prompt">
        <summary>{t('ai.options.summary')}</summary>

        {mode !== 'classify' && (
          <>
            <label className="ai-toggle-row">
              <input
                type="checkbox"
                checked={fewShot}
                disabled={fewShotAvailable === 0}
                onChange={(e) => onSetFewShot(e.target.checked)}
              />
              {t('ai.fewShot.toggle')}
            </label>
            <p className="ai-note">
              {fewShotAvailable === 0 ? t('ai.fewShot.none') : tp('ai.fewShot.available', fewShotAvailable)}
            </p>
            {fewShot && fewShotAvailable > 0 && (
              <div className="ai-target-row">
                <label htmlFor="ai-fewshot-count">{t('ai.fewShot.showUpTo')}</label>
                <select
                  id="ai-fewshot-count"
                  value={fewShotCount}
                  onChange={(e) => onSetFewShotCount(Number(e.target.value))}
                >
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </>
        )}

        <label className="ai-toggle-row">
          <input
            type="checkbox"
            checked={recheck}
            disabled={mode !== 'prompt'}
            onChange={(e) => onSetRecheck(e.target.checked)}
          />
          {t('ai.recheck.toggle')}
        </label>
        <p className="ai-note">
          {t('ai.recheck.note')}
          {mode !== 'prompt' && ` ${t('ai.recheck.promptOnly')}`}
        </p>

        {mode === 'agent' && (
          <>
            <label className="ai-toggle-row">
              <input
                type="checkbox"
                checked={webSearchOn}
                disabled={!webSearchSupported}
                onChange={(e) => onSetWebSearch(e.target.checked)}
              />
              {t('ai.webSearch.toggle')}
            </label>
            <p className="ai-note">
              {webSearchSupported ? WEB_SEARCH_NOTE : t('ai.webSearch.unsupported')}
            </p>
          </>
        )}

        <label className="ai-toggle-row">
          <input
            type="checkbox"
            checked={saveFeedback && feedbackPossible}
            disabled={!feedbackPossible}
            onChange={(e) => onSetSaveFeedback(e.target.checked)}
          />
          {t('ai.feedback.toggle')}
        </label>
        <p className="ai-note">
          {t('ai.feedback.note')}
          {!feedbackPossible &&
            ` ${getPlatform().kind !== 'browser' ? t('ai.feedback.saveFirst') : t('ai.feedback.desktopOnly')}`}
        </p>

        {allPapers && (
          <div className="ai-target-row">
            <label htmlFor="ai-concurrency">{t('ai.concurrency.label')}</label>
            <select
              id="ai-concurrency"
              value={concurrency}
              onChange={(e) => onSetConcurrency(Number(e.target.value))}
              title={t('ai.concurrency.title')}
            >
              {[1, 2, 3, 4].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </div>
        )}

        {allPapers && (
          <div className="ai-target-row">
            <label htmlFor="ai-spend-cap">{t('ai.spendCap.label')}</label>
            <input
              id="ai-spend-cap"
              type="number"
              min="0"
              step="0.01"
              disabled={!capKnown}
              value={spendCap ?? ''}
              onChange={(e) => onSetSpendCap(e.target.value === '' ? null : Number(e.target.value))}
              placeholder={capKnown ? t('ai.spendCap.noLimit') : t('ai.spendCap.setPrices')}
              title={capKnown ? t('ai.spendCap.titleOn') : t('ai.spendCap.titleOff')}
            />
          </div>
        )}

        {(mode === 'classify' || crossCheckCfg) && (
          <div className="ai-target-row">
            <label htmlFor="ai-threshold">{t('ai.threshold.label')}</label>
            <input
              id="ai-threshold"
              type="number"
              min="0"
              max="1"
              step="0.05"
              value={confidenceThreshold}
              onChange={(e) => onSetConfidenceThreshold(Number(e.target.value))}
              title={
                mode === 'classify'
                  ? t('ai.threshold.titleClassify')
                  : t('ai.threshold.titleCross')
              }
            />
          </div>
        )}
      </details>

      <div className="ai-foot">
        <button type="button" onClick={onClose} title={t('ai.setup.cancelTitle')}>
          {t('common.cancel')}
        </button>
        <button
          type="button"
          className="primary"
          onClick={onStart}
          disabled={!selected || !canStart}
          title={blocker ?? t('ai.start.title')}
        >
          {t('ai.action.start')}
        </button>
      </div>
    </>
  )
}
