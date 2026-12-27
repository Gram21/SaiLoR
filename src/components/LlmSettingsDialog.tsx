// [impl->req~llm-730~1]
// [impl->req~llm-731~1]
// [impl->req~llm-733~1]
// [impl->req~llm-750~1]
// [impl->req~llm-430~1]
// [impl->req~llm-520~1]
// [impl->req~llm-530~1]
import { useAiStore } from '../state/aiStore'
import { getPlatform } from '../platform'
import { AiPreviewNotice } from './AiPreviewNotice'
import { rich, useT } from '../i18n'
import '../styles/ai.css'
import { Modal } from './Modal'
import { useLlmDraftForm } from './useLlmDraftForm'
import { LlmConfigList } from './LlmConfigList'
import { LlmConfigForm } from './LlmConfigForm'

/**
 * Manage the LLM targets the AI-annotation feature can call.
 *
 * Two things shape this dialog:
 *  - **The renderer never holds an API key.** `LlmConfig` has no `apiKey` field, so
 *    an existing key can only ever be reported as `hasKey` — never shown, never
 *    pre-filled. Leaving the key box blank on an edit therefore *keeps* the stored
 *    key; that is the only way to edit a target without retyping the key.
 *  - **Verify has to save.** The key must be in the store before a request can use
 *    it, so "Verify setup" writes the target first. The button says so.
 *
 * It stacks on top of the AI dialog, which sits at the shared `.modal-overlay`
 * z-index of 200; `.llm-settings-overlay` in ai.css lifts it above that.
 */
export function LlmSettingsDialog() {
  const settingsOpen = useAiStore((s) => s.settingsOpen)
  const setSettingsOpen = useAiStore((s) => s.setSettingsOpen)
  const t = useT()
  const form = useLlmDraftForm(settingsOpen)

  if (!settingsOpen) return null

  const close = () => setSettingsOpen(false)
  const browser = getPlatform().kind === 'browser'

  return (
    <Modal
      overlayClassName="llm-settings-overlay"
      onClose={close}
      className="llm-settings"
      aria-labelledby="llm-settings-title"
    >
      <div className="modal-head">
        <strong id="llm-settings-title">
          {t('llm.settings.title')}
          {form.draft
            ? form.configs.some((c) => c.id === form.draft!.id)
              ? t('llm.settings.titleEdit')
              : t('llm.settings.titleAdd')
            : ''}
        </strong>
        <button
          type="button"
          className="icon-btn"
          onClick={close}
          title={t('common.close')}
          aria-label={t('common.close')}
        >
          ×
        </button>
      </div>

      <div className="modal-body">
        <AiPreviewNotice />
        {/* Where the key ends up is the user's business, and the honest answer
            differs per runtime. Never hide this behind a "learn more". */}
        {browser ? (
          <div className="llm-warning" role="note">
            <strong>{t('llm.settings.browserWarnTitle')}</strong>
            <p>{rich('llm.settings.browserKeyBody')}</p>
          </div>
        ) : (
          <div className="llm-notice" role="note">
            {rich('llm.settings.keyNotice')}
          </div>
        )}

        {!form.draft ? (
          <LlmConfigList
            configs={form.configs}
            busy={form.busy}
            confirmId={form.confirmId}
            onEdit={form.startEdit}
            onDelete={(id) => void form.onDelete(id)}
            onAdd={form.startAdd}
          />
        ) : (
          <LlmConfigForm
            draft={form.draft}
            apiKey={form.apiKey}
            problem={form.problem}
            verifying={form.verifying}
            reply={form.reply}
            verifyError={form.verifyError}
            busy={form.busy}
            providerModels={form.providerModels}
            modelsLoading={form.modelsLoading}
            modelsError={form.modelsError}
            onPatch={form.patch}
            onReplace={form.setDraft}
            onSelectModel={form.selectModel}
            onChangeKind={form.changeKind}
            onApiKeyChange={form.setApiKey}
            onRefreshModels={form.refreshModels}
            onVerify={() => void form.onVerify()}
            onSave={() => void form.onSave()}
            onCancel={form.backToList}
          />
        )}
      </div>
    </Modal>
  )
}
