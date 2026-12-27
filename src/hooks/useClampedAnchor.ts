import { useLayoutEffect, useRef, useState } from 'react'

/** Two-pass viewport clamp for a fixed-position popover anchored at `(anchor.x, anchor.y)`. */
export function useClampedAnchor(anchor: { x: number; y: number } | null, margin = 8) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  useLayoutEffect(() => {
    if (!anchor) {
      setPos(null)
      return
    }
    const el = ref.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const left = Math.max(margin, Math.min(anchor.x, window.innerWidth - rect.width - margin))
    const top = Math.max(margin, Math.min(anchor.y, window.innerHeight - rect.height - margin))
    setPos({ left, top })
  }, [anchor, margin])
  return { ref, pos }
}
