import { PROVIDERS } from '../llm/providers'
import type { LlmConfig } from '../llm/types'
import { useT } from '../i18n'

interface LlmConfigListProps {
  configs: LlmConfig[]
  busy: boolean
  confirmId: string | null
  onEdit: (config: LlmConfig) => void
  onDelete: (id: string) => void
  onAdd: () => void
}

/** Configured LLM targets list inside `LlmSettingsDialog`. */
export function LlmConfigList({ configs, busy, confirmId, onEdit, onDelete, onAdd }: LlmConfigListProps) {
  const t = useT()

  return (
    <>
      {configs.length === 0 ? (
        <p className="llm-empty">{t('llm.settings.empty')}</p>
      ) : (
        <ul className="llm-list">
          {configs.map((config) => (
            <li key={config.id} className="llm-item">
              <div className="llm-item-main">
                <div className="llm-item-name">{config.name}</div>
                <div className="llm-item-meta">
                  {PROVIDERS[config.provider].label} · {config.model} ·{' '}
                  {config.attach === 'pdf' ? t('llm.settings.sendsPdf') : t('llm.settings.sendsText')}
                </div>
                {!config.hasKey && !config.noKey && (
                  <div className="llm-nokey">{t('llm.settings.noKeyStored')}</div>
                )}
              </div>
              <button
                type="button"
                onClick={() => onEdit(config)}
                disabled={busy}
                title={t('llm.settings.editTitle', { name: config.name })}
              >
                {t('common.edit')}
              </button>
              <button
                type="button"
                onClick={() => onDelete(config.id)}
                disabled={busy}
                title={
                  confirmId === config.id
                    ? t('llm.settings.deleteConfirmTitle', { name: config.name })
                    : t('llm.settings.deleteTitle', { name: config.name })
                }
                className={confirmId === config.id ? 'llm-danger' : undefined}
              >
                {confirmId === config.id ? t('llm.settings.sure') : t('common.delete')}
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="llm-add">
        <button
          type="button"
          className="primary"
          onClick={onAdd}
          disabled={busy}
          title={t('llm.settings.addModelTitle')}
        >
          {t('llm.settings.addModel')}
        </button>
      </div>
    </>
  )
}
