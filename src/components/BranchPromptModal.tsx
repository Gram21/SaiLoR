import type { ReactNode } from 'react'
import { Modal } from './Modal'

interface BranchPromptModalProps {
  title: string
  onClose: () => void
  role?: 'dialog' | 'alertdialog'
  ariaLabel?: string
  children: ReactNode
  actions: ReactNode
}

/**
 * Shared compact confirmation/prompt dialog shell used by the Git branch prompts
 * and `ConsolidationUpdatePrompt`.
 */
export function BranchPromptModal({
  title,
  onClose,
  role,
  ariaLabel,
  children,
  actions,
}: BranchPromptModalProps) {
  return (
    <Modal onClose={onClose} className="close-prompt" role={role} aria-label={ariaLabel}>
      <div className="modal-body">
        <h3>{title}</h3>
        {children}
      </div>
      <div className="close-prompt-actions">{actions}</div>
    </Modal>
  )
}
