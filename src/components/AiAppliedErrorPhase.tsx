import type { ReactNode } from 'react'
import type { useAiStore } from '../state/aiStore'
import { useT, tp, rich } from '../i18n'

type AiState = ReturnType<typeof useAiStore.getState>

/** Confirmation phase shown after `apply()` writes the selected AI suggestions. */
export function AiAppliedPhase({
  applied,
  feedbackResult,
  onClose,
}: {
  applied: NonNullable<AiState['applied']>
  feedbackResult: AiState['feedbackResult']
  onClose: () => void
}) {
  const t = useT()
  return (
    <>
      <p>
        {t('ai.applied.summary', {
          fields: tp('ai.applied.fields', applied.filled - (applied.replaced ?? 0)),
          replaced: applied.replaced ? `, ${tp('ai.applied.replaced', applied.replaced)}` : '',
          papers: tp('ai.papers.count', applied.papers),
        })}
        {applied.skipped > 0 && ` ${t('ai.applied.skipped', { count: applied.skipped })}`}
      </p>
      {applied.skipped > 0 && <p className="ai-note">{t('ai.applied.skipNote')}</p>}
      <p className="ai-note">{rich('ai.applied.undo')}</p>
      {feedbackResult && (
        <p className="ai-note">
          {'path' in feedbackResult
            ? t('ai.feedback.saved', { path: feedbackResult.path })
            : t('ai.feedback.failed', { error: feedbackResult.error })}
        </p>
      )}
      <div className="ai-foot">
        <button type="button" className="primary" onClick={onClose} title={t('ai.dialog.closeTitle')}>
          {t('common.close')}
        </button>
      </div>
    </>
  )
}

/** Error phase shown when an AI run fails before producing reviewable results. */
export function AiErrorPhase({
  error,
  scanned,
  canRetry,
  settingsButton,
  onClose,
  onRetry,
}: {
  error: string | null
  scanned: boolean
  canRetry: boolean
  settingsButton: ReactNode
  onClose: () => void
  onRetry: () => void
}) {
  const t = useT()
  return (
    <>
      <p className="ai-error">{error ?? t('ai.error.generic')}</p>
      <p className="ai-note">{t('ai.error.nothingWritten')}</p>
      <div className="ai-foot">
        {settingsButton}
        <span className="ai-foot-gap" />
        <button type="button" onClick={onClose} title={t('ai.dialog.closeTitle')}>
          {t('common.close')}
        </button>
        {!scanned && (
          <button
            type="button"
            className="primary"
            onClick={onRetry}
            disabled={!canRetry}
            title={t('ai.error.retryTitle')}
          >
            {t('ai.action.tryAgain')}
          </button>
        )}
      </div>
    </>
  )
}
