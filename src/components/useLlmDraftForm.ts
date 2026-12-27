import { useEffect, useRef, useState } from 'react'
import { useAiStore } from '../state/aiStore'
import { PROVIDER_LIST, PROVIDERS } from '../llm/providers'
import type { LlmConfig, ModelInfo, Provider } from '../llm/types'
import { isCloudflareAccountId } from '../llm/localUi'
import { errorMessage } from '../platform/errors'
import { useT } from '../i18n'
import { hostedPreset } from './HostedSystemOnePanel'

export const NO_MODELS: ModelInfo[] = []

/** Jev's own documented context budget; Laya's is far smaller (English 512
 *  tokens, multilingual up to 8192) — the reviewer adjusts this per target. */
export const DEFAULT_MAX_STATE_TOKENS = 60_000

/**
 * What the Provider select offers: the plain providers, plus three guided
 * entries that map onto real configs (`ollama`, local or hosted `systemone`).
 */
export type LlmKind = Provider | 'local-chat' | 'local-s1' | 'hosted-s1'

const isLoopback = (url: string) => /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(url)

export function kindOf(c: LlmConfig): LlmKind {
  if (c.provider === 'ollama') return 'local-chat'
  if (c.provider !== 'systemone') return c.provider
  return c.managed || (c.systemOneFlavor !== 'cloudflare' && isLoopback(c.baseUrl)) ? 'local-s1' : 'hosted-s1'
}

/** A blank target, ready to be filled in. */
function newDraft(): LlmConfig {
  const provider = PROVIDER_LIST[0]
  return {
    id: crypto.randomUUID(),
    name: '',
    provider: provider.id,
    baseUrl: provider.defaultBaseUrl,
    model: '',
    attach: 'text',
    hasKey: false,
  }
}

/**
 * Keeps reasoning effort and empty price fields aligned with the catalog entry
 * for `draft.model` without clobbering any price the reviewer already entered.
 */
function syncDraftWithModel(draft: LlmConfig, models: ModelInfo[]): LlmConfig {
  const model = models.find((m) => m.id === draft.model)
  let next = draft
  if (model?.reasoning) {
    if (!next.reasoningEffort || !model.reasoning.levels.includes(next.reasoningEffort)) {
      next = { ...next, reasoningEffort: model.reasoning.defaultLevel }
    }
  } else if (next.reasoningEffort !== undefined) {
    next = { ...next, reasoningEffort: undefined }
  }
  if (model?.pricing) {
    if (next.inputPrice === undefined) next = { ...next, inputPrice: model.pricing.input }
    if (next.outputPrice === undefined) next = { ...next, outputPrice: model.pricing.output }
  }
  return next
}

/**
 * State and actions for adding, editing, verifying, and deleting LLM target
 * configurations in `LlmSettingsDialog`.
 */
export function useLlmDraftForm(settingsOpen: boolean) {
  const configs = useAiStore((s) => s.configs)
  const refreshConfigs = useAiStore((s) => s.refreshConfigs)
  const saveConfig = useAiStore((s) => s.saveConfig)
  const deleteConfig = useAiStore((s) => s.deleteConfig)
  const verifyConfig = useAiStore((s) => s.verifyConfig)
  const fetchModels = useAiStore((s) => s.fetchModels)
  const clearModels = useAiStore((s) => s.clearModels)
  const modelsById = useAiStore((s) => s.models)
  const modelsLoadingById = useAiStore((s) => s.modelsLoading)
  // [impl->req~llm-30~1]
  const modelsErrorById = useAiStore((s) => s.modelsError)
  const t = useT()

  /** The target being edited/added; null means we are showing the list. */
  const [draft, setDraft] = useState<LlmConfig | null>(null)
  const [apiKey, setApiKey] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [verifying, setVerifying] = useState(false)
  const [reply, setReply] = useState<string | null>(null)
  const [verifyError, setVerifyError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  /** The target whose Delete button is waiting for its second click. */
  const [confirmId, setConfirmId] = useState<string | null>(null)

  useEffect(() => {
    if (settingsOpen) {
      void refreshConfigs()
      return
    }
    // Everything local is per-visit: a stale draft or a half-armed Delete must not
    // survive a close/reopen.
    setDraft(null)
    setApiKey('')
    setProblem(null)
    setReply(null)
    setVerifyError(null)
    setVerifying(false)
    setConfirmId(null)
  }, [settingsOpen, refreshConfigs])

  // An armed Delete disarms itself, so a forgotten click cannot bite later.
  useEffect(() => {
    if (!confirmId) return
    const timer = setTimeout(() => setConfirmId(null), 5000)
    return () => clearTimeout(timer)
  }, [confirmId])

  // When a model list finishes loading asynchronously for the active draft,
  // apply catalog defaults (reasoning effort and empty price fields) once.
  const draftId = draft?.id ?? null
  const modelsForDraft = draftId ? modelsById[draftId] : undefined
  const prevModelsRef = useRef<ModelInfo[] | undefined>(undefined)
  useEffect(() => {
    if (!draftId) {
      prevModelsRef.current = undefined
      return
    }
    if (modelsForDraft === prevModelsRef.current) return
    prevModelsRef.current = modelsForDraft
    if (!modelsForDraft || modelsForDraft.length === 0) return
    setDraft((d) => (d && d.id === draftId ? syncDraftWithModel(d, modelsForDraft) : d))
  }, [draftId, modelsForDraft])

  const patch = (change: Partial<LlmConfig>) =>
    setDraft((d) => (d ? { ...d, ...change } : d))

  const selectModel = (model: string) =>
    setDraft((d) => {
      if (!d) return d
      return syncDraftWithModel({ ...d, model }, modelsById[d.id] ?? NO_MODELS)
    })

  const startAdd = () => {
    setDraft(newDraft())
    setApiKey('')
    setProblem(null)
    setReply(null)
    setVerifyError(null)
  }

  const startEdit = (config: LlmConfig) => {
    const existingModels = modelsById[config.id] ?? NO_MODELS
    prevModelsRef.current = modelsById[config.id]
    setDraft(syncDraftWithModel({ ...config }, existingModels))
    setApiKey('')
    setProblem(null)
    setReply(null)
    setVerifyError(null)
    // Editing a target that already has a key: fetch its models once, with no
    // extra click — the key needed to do that is already stored.
    if (config.hasKey && PROVIDERS[config.provider].supportsModelListing && !modelsById[config.id] && !modelsLoadingById[config.id]) {
      void fetchModels(config)
    }
  }

  const backToList = () => {
    setDraft(null)
    setApiKey('')
    setProblem(null)
    setReply(null)
    setVerifyError(null)
  }

  const changeProvider = (id: Provider) => {
    const next = PROVIDERS[id]
    setDraft((d) =>
      d
        ? {
            ...d,
            provider: id,
            // The base URL is a property of the provider unless it is editable,
            // so switching provider must not leave the old vendor's URL behind.
            baseUrl: next.editableBaseUrl ? (next.defaultBaseUrl || '') : next.defaultBaseUrl,
            attach: next.supportsPdf ? d.attach : 'text',
            // A model name (and any reasoning effort chosen for it) belongs to
            // the old provider's catalog, not the new one. System One has no
            // listing to pick from, so it gets a sensible default instead.
            model: id === 'systemone' ? 'jev-latest' : '',
            reasoningEffort: undefined,
            maxStateTokens: id === 'systemone' ? (d.maxStateTokens ?? DEFAULT_MAX_STATE_TOKENS) : undefined,
          }
        : d,
    )
    // Ditto for the fetched list itself: it answered "what does the old
    // provider have", which is not a question about the new one.
    if (draft) clearModels(draft.id)
    setReply(null)
    setVerifyError(null)
  }

  const changeKind = (kind: LlmKind) => {
    if (kind !== 'local-chat' && kind !== 'local-s1' && kind !== 'hosted-s1') return changeProvider(kind)
    setDraft((d) => {
      if (!d) return d
      // [impl->req~llm-290~1]
      const base: LlmConfig = {
        ...d,
        attach: 'text',
        reasoningEffort: undefined,
        maxStateTokens: undefined,
        contextTokens: undefined,
        optionsBudgetTokens: undefined,
        systemOneFlavor: undefined,
        accountId: undefined,
        managed: undefined,
        model: '',
      }
      if (kind === 'hosted-s1') return hostedPreset(base, 'cloudflare')
      if (kind === 'local-chat') return { ...base, provider: 'ollama', baseUrl: PROVIDERS.ollama.defaultBaseUrl, noKey: true }
      return { ...base, provider: 'systemone', baseUrl: 'http://127.0.0.1', noKey: true }
    })
    clearModels(draft?.id ?? '')
    setReply(null)
    setVerifyError(null)
  }

  /** What is missing before this target can be saved or verified. */
  const validate = (d: LlmConfig): string | null => {
    if (!d.name.trim()) return t('llm.settings.validateName')
    if (!d.model.trim()) return t('llm.settings.validateModel')
    if (d.systemOneFlavor === 'cloudflare' && !isCloudflareAccountId(d.accountId ?? '')) {
      return t('llm.settings.validateCloudflare')
    }
    if (PROVIDERS[d.provider].editableBaseUrl && !d.baseUrl.trim()) {
      return t('llm.settings.validateBaseUrl')
    }
    // A stored key is invisible here, so "blank" only means "missing" when none is stored.
    if (!d.hasKey && !d.noKey && !apiKey.trim()) return t('llm.settings.validateApiKey')
    return null
  }

  /** The draft as it would be stored: trimmed, so a stray space cannot break a URL. */
  const cleaned = (d: LlmConfig): LlmConfig => ({
    ...d,
    name: d.name.trim(),
    model: d.model.trim(),
    baseUrl: d.baseUrl.trim(),
  })

  const onSave = async () => {
    if (!draft) return
    const bad = validate(draft)
    setProblem(bad)
    if (bad) return
    setBusy(true)
    try {
      await saveConfig(cleaned(draft), apiKey.trim() || undefined)
      backToList()
    } catch (err) {
      setProblem(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const onVerify = async () => {
    if (!draft) return
    const bad = validate(draft)
    setProblem(bad)
    if (bad) return
    setReply(null)
    setVerifyError(null)
    setVerifying(true)
    const key = apiKey.trim()
    try {
      const answer = await verifyConfig(cleaned(draft), key || undefined)
      setReply(answer)
      // The key is stored now (verifyConfig saves before it calls), so the box
      // must go back to "stored" — the renderer cannot show it again anyway.
      if (key) {
        setDraft((d) => (d ? { ...d, hasKey: true } : d))
        setApiKey('')
      }
    } catch (err) {
      setVerifyError(errorMessage(err))
    } finally {
      setVerifying(false)
    }
  }

  // [impl->req~llm-20~1]
  const onDelete = async (id: string) => {
    if (confirmId !== id) {
      setConfirmId(id)
      return
    }
    setConfirmId(null)
    setBusy(true)
    try {
      await deleteConfig(id)
    } finally {
      setBusy(false)
    }
  }

  const refreshModels = () => {
    if (!draft) return
    void fetchModels(draft, apiKey.trim() || undefined, { force: true })
  }

  return {
    configs,
    draft,
    setDraft,
    apiKey,
    setApiKey,
    problem,
    verifying,
    reply,
    verifyError,
    busy,
    confirmId,
    providerModels: draft ? (modelsById[draft.id] ?? NO_MODELS) : NO_MODELS,
    modelsLoading: draft ? Boolean(modelsLoadingById[draft.id]) : false,
    modelsError: draft ? (modelsErrorById[draft.id] ?? null) : null,
    patch,
    selectModel,
    startAdd,
    startEdit,
    backToList,
    changeKind,
    refreshModels,
    onSave,
    onVerify,
    onDelete,
  }
}
