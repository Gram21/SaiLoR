import type { AiMode } from '../state/aiStore'
import type { LlmConfig } from '../llm/types'
import { Spinner } from './Spinner'
import { PHASE_LINE } from './aiDialogHelpers'
import { useT } from '../i18n'

interface AiRunningPhaseProps {
  phase: string
  selected: LlmConfig | null
  elapsed: number
  batchDone: number
  batchTotal: number
  capKnown: boolean
  spentSoFar: number
  inFlightPapers: { id: string; title: string }[]
  retryNotice: string | null
  mode: AiMode
  agentEvents: string[]
  onSkipPaper: (id: string) => void
  onCancel: () => void
}

/** In-flight progress phase of `AiDialog`. */
export function AiRunningPhase({
  phase,
  selected,
  elapsed,
  batchDone,
  batchTotal,
  capKnown,
  spentSoFar,
  inFlightPapers,
  retryNotice,
  mode,
  agentEvents,
  onSkipPaper,
  onCancel,
}: AiRunningPhaseProps) {
  const t = useT()

  return (
    <>
      <div className="ai-running" role="status">
        <Spinner />
        <span className="ai-phase">
          {phase === 'calling'
            ? t('ai.phase.calling', { model: selected?.model ?? t('ai.phase.theModel') })
            : t(PHASE_LINE[phase])}
        </span>
        <span className="ai-elapsed">{elapsed}s</span>
      </div>
      {batchTotal > 1 && (
        <>
          <p className="ai-note">
            {t('ai.batch.progress', { done: batchDone, total: batchTotal })}
            {capKnown && ` · ${t('ai.batch.spent', { amount: `$${spentSoFar.toFixed(2)}` })}`}
          </p>
          {inFlightPapers.length > 0 && (
            <ul className="ai-note-list ai-inflight-list">
              {inFlightPapers.map((p) => (
                <li key={p.id}>
                  {p.title}
                  <button type="button" onClick={() => onSkipPaper(p.id)} title={t('ai.inflight.skipTitle')}>
                    {t('ai.action.skip')}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {retryNotice && <p className="ai-note ai-retry">{retryNotice}</p>}
      {mode === 'agent' && agentEvents.length > 0 && (
        <ul className="ai-note-list ai-agent-events">
          {agentEvents.map((m, i) => (
            <li key={i}>{m}</li>
          ))}
        </ul>
      )}
      <p className="ai-note">{t('ai.running.hint')}</p>
      <div className="ai-foot">
        <button type="button" onClick={onCancel} title={t('ai.running.cancelTitle')}>
          {t('common.cancel')}
        </button>
      </div>
    </>
  )
}
