import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'

const FOCUSABLE =
  'button:not([disabled]), select:not([disabled]), input:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'

/** Mounted modals in open order; only the top-most modal reacts to Escape. */
const modalStack: symbol[] = []

interface ModalProps {
  /** Called on a click on the overlay (and on Escape unless `onEscape` or `closeOnEscape={false}` is set). Without it, the overlay does not close the dialog. */
  onClose?: () => void
  /** Custom Escape handler; overrides `onClose` for the Escape key. */
  onEscape?: () => void
  /** Set `false` to prevent Escape from calling `onClose` (modal still blocks Escape from reaching lower modals). */
  closeOnEscape?: boolean
  /** Focus the first focusable element on mount and restore prior focus on unmount. */
  restoreFocus?: boolean
  /** Extra classes after `modal-overlay`. */
  overlayClassName?: string
  /** Extra classes after `modal`. */
  className?: string
  role?: 'dialog' | 'alertdialog'
  /** Let the help overlay stay on top of this dialog (`useKeybindings`). */
  yieldsToHelp?: boolean
  'aria-label'?: string
  'aria-labelledby'?: string
  children: ReactNode
}

// [impl->req~ui-180~1]
/** Overlay and dialog frame shared by all dialogs. Keeps Tab inside the dialog and routes Escape to the top-most modal. */
export function Modal({
  onClose,
  onEscape,
  closeOnEscape = true,
  restoreFocus = false,
  overlayClassName,
  className,
  role = 'dialog',
  yieldsToHelp,
  children,
  ...aria
}: ModalProps) {
  const ref = useRef<HTMLDivElement>(null)
  const escapeHandlerRef = useRef<(() => void) | undefined>(undefined)
  escapeHandlerRef.current = closeOnEscape ? (onEscape ?? onClose) : undefined

  useEffect(() => {
    const id = Symbol('modal')
    modalStack.push(id)
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      if (modalStack[modalStack.length - 1] !== id) return
      const handler = escapeHandlerRef.current
      if (!handler) return
      e.preventDefault()
      handler()
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      const idx = modalStack.lastIndexOf(id)
      if (idx !== -1) modalStack.splice(idx, 1)
    }
  }, [])

  useEffect(() => {
    if (!restoreFocus) return
    const back = document.activeElement instanceof HTMLElement ? document.activeElement : null
    ref.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus()
    return () => {
      back?.focus()
    }
  }, [restoreFocus])

  const trapTab = (e: KeyboardEvent) => {
    if (e.key !== 'Tab' || !ref.current) return
    const items = Array.from(ref.current.querySelectorAll<HTMLElement>(FOCUSABLE))
    const first = items[0]
    const last = items[items.length - 1]
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault()
      last?.focus()
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault()
      first?.focus()
    }
  }

  return (
    <div className={overlayClassName ? `modal-overlay ${overlayClassName}` : 'modal-overlay'} onClick={onClose} data-yields-to-help={yieldsToHelp ? '' : undefined}>
      <div
        ref={ref}
        className={className ? `modal ${className}` : 'modal'}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={trapTab}
        role={role}
        aria-modal="true"
        {...aria}
      >
        {children}
      </div>
    </div>
  )
}
