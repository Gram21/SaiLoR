// [impl->req~ui-60~1]
import { useStore } from '../state/store'
import { useT } from '../i18n'
import { Modal } from './Modal'

// [impl->req~ui-60~1]
/** Modal-ish banner surfacing load/save errors with friendly details. */
export function ErrorPanel() {
  const t = useT()
  const error = useStore((s) => s.loadError)
  const clearError = useStore((s) => s.clearError)
  if (!error) return null

  return (
    <Modal
      role="alertdialog"
      onClose={clearError}
      overlayClassName="error-overlay"
      className="error-box"
      aria-label={error.message}
    >
      <div className="error-head">
        <strong>{error.message}</strong>
        <button type="button" className="icon-btn" onClick={clearError} title={t('common.close')}>
          ×
        </button>
      </div>
      {error.details.length > 0 && (
        <ul className="error-details">
          {error.details.map((d, i) => (
            <li key={i}>{d}</li>
          ))}
        </ul>
      )}
    </Modal>
  )
}
