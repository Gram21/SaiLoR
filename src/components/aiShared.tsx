import type { ReactNode } from 'react'
import { PROVIDERS } from '../llm/providers'
import type { LlmConfig } from '../llm/types'
import { ComboBox } from './ComboBox'
import { tp, useT, type PluralKey } from '../i18n'

export function modelOption(c: LlmConfig): { id: string; label: string } {
  return { id: c.id, label: `${c.name} — ${PROVIDERS[c.provider].label} · ${c.model}` }
}

/** Shared model picker row with optional settings gear button (`AiDialog` & `AiScreeningDialog`). */
export function AiModelPickerRow({
  labelledBy,
  value,
  options,
  onChange,
  onOpenSettings,
}: {
  labelledBy: string
  value: string | null
  options: { id: string; label: string }[]
  onChange: (id: string | null) => void
  onOpenSettings?: () => void
}) {
  const t = useT()
  return (
    <div className="ai-target-row" role="group" aria-labelledby={labelledBy}>
      <ComboBox value={value} options={options} onChange={onChange} />
      {onOpenSettings && (
        <button
          type="button"
          className="icon-btn"
          onClick={onOpenSettings}
          title={t('ai.models.title')}
          aria-label={t('ai.models.title')}
        >
          ⚙
        </button>
      )}
    </div>
  )
}

export interface AiNoteItem {
  key: string
  lead: string
  reason: string
}

/** Shared collapsible `<details>` notes/errors list (`AiDialog` & `AiScreeningDialog`). */
export function AiNotesList({
  summary,
  summaryText,
  items,
  rejected = false,
  intro,
}: {
  summary?: PluralKey
  summaryText?: string
  items: AiNoteItem[]
  rejected?: boolean
  intro?: ReactNode
}) {
  useT()
  if (items.length === 0) return null
  return (
    <details className={rejected ? 'ai-notes ai-notes-rejected' : 'ai-notes'}>
      <summary>{summaryText ?? (summary ? tp(summary, items.length) : '')}</summary>
      {intro}
      <ul className="ai-note-list">
        {items.map((item) => (
          <li key={item.key}>
            <span className="ai-field-path">{item.lead}</span>
            <span className="ai-note-reason">{item.reason}</span>
          </li>
        ))}
      </ul>
    </details>
  )
}

/** Shared token/request/cost usage line shown at the bottom of review phases. */
export function AiRunUsage({
  calls,
  inputTokens,
  outputTokens,
  webSearches = 0,
  cost,
}: {
  calls: number
  inputTokens: number
  outputTokens: number
  webSearches?: number
  cost: number | null
}) {
  const t = useT()
  if (calls === 0 && inputTokens === 0 && outputTokens === 0) return null
  return (
    <p className="ai-note ai-usage">
      {tp('ai.usage.requests', calls)} · {t('ai.usage.tokens', { input: inputTokens, output: outputTokens })}
      {webSearches > 0 && ` · ${tp('ai.usage.webSearches', webSearches)}`}
      {cost !== null && ` · ≈ $${cost.toFixed(2)}`}
    </p>
  )
}

/** Shared one-time confirmation box for enabling "all papers" mode. */
export function AiAllPapersConfirm({
  warning,
  cancelLabel,
  cancelTitle,
  confirmLabel,
  confirmTitle,
  confirmDisabled,
  onCancel,
  onConfirm,
}: {
  warning: string
  cancelLabel: string
  cancelTitle?: string
  confirmLabel: string
  confirmTitle?: string
  confirmDisabled: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  return (
    <div className="ai-confirm">
      <p className="ai-note">{warning}</p>
      <div className="ai-foot">
        <button type="button" onClick={onCancel} title={cancelTitle}>
          {cancelLabel}
        </button>
        <button
          type="button"
          className="primary"
          disabled={confirmDisabled}
          onClick={onConfirm}
          title={confirmTitle}
        >
          {confirmLabel}
        </button>
      </div>
    </div>
  )
}
