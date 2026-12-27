import { useCallback, useEffect, useRef, useState } from 'react'
import { copyText } from '../clipboard'

/**
 * Copies text to the clipboard and exposes a transient `copied` flag that
 * resets after `durationMs`, cancelling any pending timer on unmount.
 */
export function useCopyFeedback(durationMs = 2000) {
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (timerRef.current !== null) clearTimeout(timerRef.current)
    }
  }, [])

  const copy = useCallback(
    (text: string) => {
      void copyText(text).then((ok) => {
        if (!ok || !mountedRef.current) return
        setCopied(true)
        if (timerRef.current !== null) clearTimeout(timerRef.current)
        timerRef.current = setTimeout(() => {
          timerRef.current = null
          if (mountedRef.current) setCopied(false)
        }, durationMs)
      })
    },
    [durationMs],
  )

  return { copied, copy }
}
