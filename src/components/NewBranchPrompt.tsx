import { useEffect, useRef } from 'react'
import { useT } from '../i18n'
import { useGitStore } from '../state/gitStore'
import { BranchPromptModal } from './BranchPromptModal'

/**
 * The branch switcher's "New branch…" entry: a name, created at the current
 * commit (`git branch`), then handed straight to the ordinary
 * `requestSwitchBranch` flow — carrying uncommitted changes over into a
 * branch that was just cut from here can never itself conflict, so it works
 * exactly like switching to any other branch.
 */
export function NewBranchPrompt() {
  const t = useT()
  const prompt = useGitStore((s) => s.panel?.newBranchPrompt ?? null)
  const busy = useGitStore((s) => s.panel?.phase === 'working')
  const setName = useGitStore((s) => s.setNewBranchName)
  const close = useGitStore((s) => s.closeNewBranchPrompt)
  const create = useGitStore((s) => s.createAndSwitchBranch)
  const inputRef = useRef<HTMLInputElement>(null)
  const open = prompt !== null

  useEffect(() => {
    if (open) inputRef.current?.focus()
  }, [open])

  if (!prompt) return null

  const submit = () => {
    if (!busy && prompt.name.trim()) void create()
  }

  return (
    <BranchPromptModal
      title={t('git.newBranch.title')}
      onClose={close}
      ariaLabel={t('git.newBranch.title')}
      actions={
        <>
          <button type="button" onClick={close} disabled={busy} title={t('git.newBranch.cancelTitle')}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="primary"
            onClick={submit}
            disabled={busy || !prompt.name.trim()}
            title={t('git.newBranch.createTitle')}
          >
            {busy ? t('git.newBranch.creating') : t('git.newBranch.create')}
          </button>
        </>
      }
    >
      <p>{t('git.newBranch.body')}</p>
      <input
        ref={inputRef}
        className="field-input"
        type="text"
        value={prompt.name}
        placeholder="branch-name"
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') submit()
        }}
      />
      {prompt.error && <p className="git-message-text git-message-error">{prompt.error}</p>}
    </BranchPromptModal>
  )
}
