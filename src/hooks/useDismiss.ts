import { useEffect, useRef, type RefObject } from 'react'

interface DismissOptions {
  /** Additional refs whose subtrees do not count as an outside click. */
  ignoreRefs?: ReadonlyArray<RefObject<Node | null>>
  /** CSS selector matching elements that do not count as an outside click. */
  ignoreSelector?: string
  /** Close on Escape key (default true). */
  escape?: boolean
}

/** Calls `onDismiss` on an outside mousedown or Escape key while `active` is true. */
export function useDismiss(
  active: boolean,
  ref: RefObject<Node | null>,
  onDismiss: () => void,
  options?: DismissOptions,
) {
  const onDismissRef = useRef(onDismiss)
  onDismissRef.current = onDismiss
  const optionsRef = useRef(options)
  optionsRef.current = options

  useEffect(() => {
    if (!active) return
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node | null
      if (!target) return
      if (ref.current?.contains(target)) return
      const opts = optionsRef.current
      if (opts?.ignoreRefs?.some((r) => r.current?.contains(target))) return
      if (opts?.ignoreSelector && target instanceof Element && target.closest(opts.ignoreSelector)) return
      onDismissRef.current()
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (optionsRef.current?.escape === false) return
      if (e.key === 'Escape') {
        e.preventDefault()
        onDismissRef.current()
      }
    }
    document.addEventListener('mousedown', onMouseDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onMouseDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [active, ref])
}
