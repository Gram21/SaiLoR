import { useEffect, useRef } from 'react'

/** Default vertical cap matching `Field.tsx`'s `StringField`. */
const DEFAULT_MAX_HEIGHT = 240

interface AutoGrowTextareaProps {
  value: string
  onChange: (value: string) => void
  id?: string
  className?: string
  placeholder?: string
  ariaLabel?: string
  maxHeight?: number
  /** When true, stays single-line until focused and collapses back on blur. */
  collapseOnBlur?: boolean
}

/**
 * Single-row `<textarea>` that grows to fit its content up to `maxHeight`.
 * Shared between Git commit messages (focus-gated via `collapseOnBlur`) and
 * merge conflict resolution (always expanded).
 */
export function AutoGrowTextarea({
  value,
  onChange,
  id,
  className,
  placeholder,
  ariaLabel,
  maxHeight = DEFAULT_MAX_HEIGHT,
  collapseOnBlur = false,
}: AutoGrowTextareaProps) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const focusedRef = useRef(!collapseOnBlur)

  const syncHeight = (expanded: boolean) => {
    const el = ref.current
    if (!el) return
    el.style.height = ''
    if (!expanded) return
    el.style.height = `${Math.min(el.scrollHeight, maxHeight)}px`
  }

  useEffect(() => {
    if (!collapseOnBlur) {
      syncHeight(true)
    } else if (focusedRef.current) {
      syncHeight(true)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, collapseOnBlur, maxHeight])

  const baseClass = `field-input field-textarea${className ? ` ${className}` : ''}`

  return (
    <textarea
      ref={ref}
      id={id}
      rows={1}
      className={collapseOnBlur ? baseClass : `${baseClass} expanded`}
      value={value}
      placeholder={placeholder}
      aria-label={ariaLabel}
      onFocus={(e) => {
        if (!collapseOnBlur) return
        focusedRef.current = true
        e.currentTarget.classList.add('expanded')
        syncHeight(true)
      }}
      onBlur={(e) => {
        if (!collapseOnBlur) return
        focusedRef.current = false
        e.currentTarget.classList.remove('expanded')
        syncHeight(false)
      }}
      onChange={(e) => onChange(e.target.value)}
    />
  )
}
