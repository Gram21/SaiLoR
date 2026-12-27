import { useEffect, useLayoutEffect, useState, type KeyboardEvent, type RefObject } from 'react'

/** Keep in sync with `.combo-menu`'s `max-height` in index.css — used to
 *  decide whether there's enough room to open downward at all. */
export const FLOATING_MENU_MAX_HEIGHT = 240

export interface FloatingMenuRect {
  left: number
  width: number
  maxHeight: number
  /** Exactly one of `top`/`bottom` is set — `bottom` when the menu opens
   *  upward so it grows away from whichever screen edge triggered the flip. */
  top?: number
  bottom?: number
}

interface UseFloatingMenuOptions {
  anchorRef: RefObject<HTMLElement | null>
  open: boolean
  setOpen: (open: boolean) => void
  itemCount: number
  /** Max height threshold used to decide whether to flip upward. */
  maxHeight?: number
  /** Called once per open to compute desired horizontal width before layout updates. */
  measureDesiredWidth?: () => number
  /** Compute horizontal placement from the anchor rect and desired width. */
  computeHorizontal?: (anchor: DOMRect, desiredWidth: number, anchorEl: HTMLElement) => { left: number; width: number }
}

/** Shared floating listbox state: viewport-aware open-up positioning, scroll/resize
 *  tracking, highlight clamping, and keyboard navigation. */
export function useFloatingMenu({
  anchorRef,
  open,
  setOpen,
  itemCount,
  maxHeight: flipThreshold = FLOATING_MENU_MAX_HEIGHT,
  measureDesiredWidth,
  computeHorizontal,
}: UseFloatingMenuOptions) {
  const [highlight, setHighlight] = useState(0)
  const [rect, setRect] = useState<FloatingMenuRect | null>(null)

  useLayoutEffect(() => {
    if (!open) return
    const desiredWidth = measureDesiredWidth ? measureDesiredWidth() : 0
    const update = () => {
      const el = anchorRef.current
      if (!el) return
      const r = el.getBoundingClientRect()
      const spaceBelow = window.innerHeight - r.bottom
      const spaceAbove = r.top
      const openUp = spaceBelow < flipThreshold && spaceAbove > spaceBelow
      const maxHeight = Math.max(0, (openUp ? spaceAbove : spaceBelow) - 8)
      const { left, width } = computeHorizontal
        ? computeHorizontal(r, desiredWidth, el)
        : { left: r.left, width: Math.max(r.width, desiredWidth) }
      setRect(
        openUp
          ? { left, width, bottom: window.innerHeight - r.top + 4, maxHeight }
          : { left, width, top: r.bottom + 4, maxHeight },
      )
    }
    update()
    window.addEventListener('scroll', update, true)
    window.addEventListener('resize', update)
    return () => {
      window.removeEventListener('scroll', update, true)
      window.removeEventListener('resize', update)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  useEffect(() => {
    if (highlight >= itemCount) setHighlight(itemCount > 0 ? itemCount - 1 : 0)
  }, [itemCount, highlight])

  const handleKeyDown = (
    e: KeyboardEvent<HTMLInputElement>,
    handlers: {
      onOpen: () => void
      onSelect: (index: number) => void
    },
  ): boolean => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (!open) handlers.onOpen()
      else setHighlight((h) => Math.min(itemCount - 1, h + 1))
      return true
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      setHighlight((h) => Math.max(0, h - 1))
      return true
    }
    if (e.key === 'Enter') {
      if (open && highlight >= 0 && highlight < itemCount) {
        e.preventDefault()
        handlers.onSelect(highlight)
        return true
      }
      return false
    }
    if (e.key === 'Escape' && open) {
      e.preventDefault()
      setOpen(false)
      return true
    }
    return false
  }

  return { highlight, setHighlight, rect, handleKeyDown }
}
