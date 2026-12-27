import { PROVIDER_LIST, PROVIDERS } from '../llm/providers'
import type { Attach, LlmConfig, ModelInfo } from '../llm/types'
import { ModelPicker } from './ModelPicker'
import { ContextFields } from './ContextFields'
import { HostedSystemOnePanel } from './HostedSystemOnePanel'
import { LocalChatPanel } from './LocalChatPanel'
import { LocalSystemOnePanel } from './LocalSystemOnePanel'
import { rich, tp, useT, type MessageKey } from '../i18n'
import { DEFAULT_MAX_STATE_TOKENS, kindOf, NO_MODELS, type LlmKind } from './useLlmDraftForm'

/**
 * A human-readable list of the providers that can take a PDF, derived from
 * `PROVIDER_LIST` rather than hand-written — a hardcoded sentence here already
 * went stale once (Google shipped, the text didn't), so it now can't again.
 */
const pdfCapableProviders = (and: string) => {
  const names = PROVIDER_LIST.filter((p) => p.supportsPdf).map((p) => p.label)
  if (names.length <= 1) return names.join('')
  return `${names.slice(0, -1).join(', ')} ${and} ${names[names.length - 1]}`
}

const GUIDED: { id: LlmKind; label: MessageKey }[] = [
  { id: 'local-chat', label: 'llm.settings.guidedLocalChat' },
  { id: 'local-s1', label: 'llm.settings.guidedLocalS1' },
  { id: 'hosted-s1', label: 'llm.settings.guidedHostedS1' },
]

const CLOUD_PROVIDERS = PROVIDER_LIST.filter((p) => p.id !== 'systemone' && p.id !== 'ollama')

interface LlmConfigFormProps {
  draft: LlmConfig
  apiKey: string
  problem: string | null
  verifying: boolean
  reply: string | null
  verifyError: string | null
  busy: boolean
  providerModels: ModelInfo[]
  modelsLoading: boolean
  modelsError: string | null
  onPatch: (change: Partial<LlmConfig>) => void
  onReplace: (config: LlmConfig) => void
  onSelectModel: (model: string) => void
  onChangeKind: (kind: LlmKind) => void
  onApiKeyChange: (key: string) => void
  onRefreshModels: () => void
  onVerify: () => void
  onSave: () => void
  onCancel: () => void
}

/** Add/edit form for a single LLM target inside `LlmSettingsDialog`. */
export function LlmConfigForm({
  draft,
  apiKey,
  problem,
  verifying,
  reply,
  verifyError,
  busy,
  providerModels,
  modelsLoading,
  modelsError,
  onPatch,
  onReplace,
  onSelectModel,
  onChangeKind,
  onApiKeyChange,
  onRefreshModels,
  onVerify,
  onSave,
  onCancel,
}: LlmConfigFormProps) {
  const t = useT()
  const info = PROVIDERS[draft.provider]
  const kind = kindOf(draft)
  const cloudflare = draft.systemOneFlavor === 'cloudflare'
  // The guided panels bring their own URL and model fields.
  const ownsEndpoint = kind === 'local-chat' || kind === 'local-s1' || cloudflare
  const urlEditable = info.editableBaseUrl
  const modelListingSupported = info.supportsModelListing
  const selectedModel = providerModels.find((m) => m.id === draft.model) ?? null

  return (
    <form
      className="llm-form"
      onSubmit={(e) => {
        e.preventDefault()
        onSave()
      }}
    >
      <div className="llm-row">
        <label htmlFor="llm-name" className="llm-label">
          {t('llm.settings.name')}
        </label>
        <input
          id="llm-name"
          type="text"
          value={draft.name}
          onChange={(e) => onPatch({ name: e.target.value })}
          placeholder={t('llm.settings.namePlaceholder')}
          required
        />
      </div>
      <p className="llm-hint">{t('llm.settings.nameHint')}</p>

      <div className="llm-row">
        <label htmlFor="llm-provider" className="llm-label">
          {t('llm.settings.provider')}
        </label>
        <select
          id="llm-provider"
          value={kind}
          onChange={(e) => onChangeKind(e.target.value as LlmKind)}
        >
          {CLOUD_PROVIDERS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
          {GUIDED.map((g) => (
            <option key={g.id} value={g.id}>
              {t(g.label)}
            </option>
          ))}
        </select>
      </div>

      {kind === 'local-chat' && <LocalChatPanel draft={draft} patch={onPatch} />}
      {kind === 'local-s1' && <LocalSystemOnePanel draft={draft} patch={onPatch} />}
      {kind === 'hosted-s1' && <HostedSystemOnePanel draft={draft} replace={onReplace} />}

      {!ownsEndpoint && (
        <>
          <div className="llm-row">
            <label htmlFor="llm-url" className="llm-label">
              {t('llm.settings.baseUrl')}
            </label>
            <input
              id="llm-url"
              type="text"
              value={draft.baseUrl}
              onChange={(e) => onPatch({ baseUrl: e.target.value })}
              readOnly={!urlEditable}
              required={urlEditable}
              placeholder={urlEditable ? 'http://localhost:1234' : ''}
              title={
                urlEditable
                  ? t('llm.settings.baseUrlTitle')
                  : t('llm.settings.fixedFor', { provider: info.label })
              }
            />
          </div>
          <p className="llm-hint">
            {urlEditable ? t('llm.settings.urlHint') : t('llm.settings.urlFixedHint')}
          </p>

          <div className="llm-row">
            <label htmlFor="llm-model" className="llm-label">
              {t('llm.settings.model')}
            </label>
            <div className="llm-model-field">
              <ModelPicker
                id="llm-model"
                value={draft.model}
                onChange={onSelectModel}
                models={modelListingSupported ? providerModels : NO_MODELS}
                loading={modelListingSupported && modelsLoading}
                providerLabel={info.label}
                placeholder={t('llm.settings.modelPlaceholder')}
              />
              {modelListingSupported && (
                <button
                  type="button"
                  onClick={onRefreshModels}
                  disabled={modelsLoading || (!draft.hasKey && !apiKey.trim())}
                  title={
                    !draft.hasKey && !apiKey.trim()
                      ? t('llm.settings.fetchNeedsKey')
                      : t('llm.settings.fetchTitle', { provider: info.label })
                  }
                >
                  {modelsLoading
                    ? t('common.loading')
                    : providerModels.length > 0
                      ? t('llm.settings.refresh')
                      : t('llm.settings.loadModels')}
                </button>
              )}
            </div>
          </div>
          <p className="llm-hint">
            {!modelListingSupported
              ? t('llm.settings.compatibleHint')
              : providerModels.length > 0
                ? tp('llm.settings.modelsLoaded', providerModels.length, { provider: info.label })
                : t('llm.settings.typeNameHint')}
          </p>
          {modelListingSupported && modelsError && (
            <p role="alert" className="llm-problem">
              {t('llm.settings.modelsError', { error: modelsError })}
            </p>
          )}
        </>
      )}

      {selectedModel?.reasoning && (
        <div className="llm-row">
          <label htmlFor="llm-effort" className="llm-label">
            {t('llm.settings.effort')}
          </label>
          <select
            id="llm-effort"
            value={draft.reasoningEffort ?? selectedModel.reasoning.defaultLevel}
            onChange={(e) => onPatch({ reasoningEffort: e.target.value })}
          >
            {selectedModel.reasoning.levels.map((lvl) => (
              <option key={lvl} value={lvl}>
                {lvl}
              </option>
            ))}
          </select>
        </div>
      )}
      {selectedModel?.reasoning && <p className="llm-hint">{t('llm.settings.effortHint')}</p>}

      <div className="llm-row">
        <label htmlFor="llm-input-price" className="llm-label">
          {t('llm.settings.inputPrice')}
        </label>
        <input
          id="llm-input-price"
          type="number"
          min="0"
          step="0.01"
          value={draft.inputPrice ?? ''}
          onChange={(e) =>
            onPatch({ inputPrice: e.target.value === '' ? undefined : Number(e.target.value) })
          }
        />
      </div>
      <div className="llm-row">
        <label htmlFor="llm-output-price" className="llm-label">
          {t('llm.settings.outputPrice')}
        </label>
        <input
          id="llm-output-price"
          type="number"
          min="0"
          step="0.01"
          value={draft.outputPrice ?? ''}
          onChange={(e) =>
            onPatch({ outputPrice: e.target.value === '' ? undefined : Number(e.target.value) })
          }
        />
      </div>
      <p className="llm-hint">{t('llm.settings.priceHint')}</p>

      {kind !== 'local-chat' &&
        (draft.provider === 'systemone' || draft.provider === 'openai-compatible' || draft.contextTokens !== undefined) && (
          <ContextFields draft={draft} patch={onPatch} />
        )}

      {/* Older System One targets stored only this budget; new ones use the context window above. */}
      {draft.provider === 'systemone' && draft.contextTokens === undefined && (
        <>
          <div className="llm-row">
            <label htmlFor="llm-max-state-tokens" className="llm-label">
              {t('llm.settings.maxStateTokens')}
            </label>
            <input
              id="llm-max-state-tokens"
              type="number"
              min="1"
              step="1"
              value={draft.maxStateTokens ?? DEFAULT_MAX_STATE_TOKENS}
              onChange={(e) =>
                onPatch({
                  maxStateTokens: e.target.value === '' ? undefined : Number(e.target.value),
                })
              }
            />
          </div>
          <p className="llm-hint">{t('llm.settings.stateBudgetHint')}</p>
        </>
      )}

      {urlEditable && !draft.managed && !cloudflare && (
        <div className="llm-row">
          <label htmlFor="llm-nokey" className="llm-label">
            {t('llm.settings.noKey')}
          </label>
          <input
            id="llm-nokey"
            type="checkbox"
            checked={draft.noKey ?? false}
            onChange={(e) => onPatch({ noKey: e.target.checked })}
          />
        </div>
      )}
      {urlEditable && !draft.managed && !cloudflare && (
        <p className="llm-hint">{t('llm.settings.noKeyHint')}</p>
      )}

      {!draft.managed && (
        <>
          <div className="llm-row">
            <label htmlFor="llm-key" className="llm-label">
              {cloudflare ? t('llm.settings.apiToken') : t('llm.settings.apiKey')}
            </label>
            <input
              id="llm-key"
              type="password"
              autoComplete="off"
              value={apiKey}
              onChange={(e) => onApiKeyChange(e.target.value)}
              placeholder={
                draft.hasKey
                  ? t('llm.settings.keyStored')
                  : draft.noKey
                    ? t('llm.settings.keyNotNeeded')
                    : t('llm.settings.keyPaste')
              }
              disabled={draft.noKey && !draft.hasKey}
              required={!draft.hasKey && !draft.noKey}
            />
          </div>
          <p className="llm-hint">{rich('llm.settings.keyHint')}</p>
        </>
      )}

      {draft.provider !== 'systemone' && (
        <>
          <div className="llm-row">
            <label htmlFor="llm-attach" className="llm-label">
              {t('llm.settings.sendAs')}
            </label>
            <select
              id="llm-attach"
              value={draft.attach}
              onChange={(e) => onPatch({ attach: e.target.value as Attach })}
            >
              <option value="text">{t('llm.settings.attachText')}</option>
              <option
                value="pdf"
                disabled={!info.supportsPdf}
                title={
                  info.supportsPdf
                    ? t('llm.settings.attachPdfTitle')
                    : t('llm.settings.attachPdfNoTitle')
                }
              >
                {t('llm.settings.attachPdf')}
                {info.supportsPdf ? '' : t('llm.settings.attachPdfUnsupported')}
              </option>
            </select>
          </div>
          <p className="llm-hint">
            {info.supportsPdf
              ? t('llm.settings.attachHintPdf')
              : t('llm.settings.pdfUnsupportedHint', { providers: pdfCapableProviders(t('llm.settings.and')) })}
          </p>
        </>
      )}

      {problem && (
        <p role="alert" className="llm-problem">
          {problem}
        </p>
      )}

      <div className="llm-verify">
        <div className="llm-verify-row">
          <button
            type="button"
            onClick={onVerify}
            disabled={verifying || busy}
            title={t('llm.settings.verifyTitle')}
          >
            {verifying ? t('llm.common.checking') : t('llm.settings.verify')}
          </button>
          <span className="llm-verify-hint">{rich('llm.settings.verifyHint')}</span>
        </div>
        {verifying && (
          <p role="status" className="llm-status">
            {t('llm.settings.verifyWaiting', { provider: info.label })}
          </p>
        )}
        {reply !== null && !verifying && (
          <p role="status" className="llm-status-ok">
            {t('llm.settings.verifyOk', { provider: info.label, reply })}
          </p>
        )}
        {verifyError && !verifying && (
          <p role="alert" className="llm-status-error">
            {verifyError}
          </p>
        )}
      </div>

      <div className="llm-actions">
        <button
          type="button"
          onClick={onCancel}
          disabled={busy || verifying}
          title={t('llm.settings.cancelTitle')}
        >
          {t('common.cancel')}
        </button>
        <button
          type="submit"
          className="primary"
          disabled={busy || verifying}
          title={t('llm.settings.saveTitle')}
        >
          {busy ? t('llm.settings.saving') : t('common.save')}
        </button>
      </div>
    </form>
  )
}
