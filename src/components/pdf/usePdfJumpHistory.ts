import { useCallback, useRef, useState, type RefObject } from 'react'

const JUMP_THRESHOLD = 24

/** Back/forward scroll history for in-PDF internal link jumps. */
export function usePdfJumpHistory(containerRef: RefObject<HTMLDivElement | null>) {
  const backStackRef = useRef<number[]>([])
  const forwardStackRef = useRef<number[]>([])
  const [canJumpBack, setCanJumpBack] = useState(false)
  const [canJumpForward, setCanJumpForward] = useState(false)

  const syncJumpNav = useCallback(() => {
    setCanJumpBack(backStackRef.current.length > 0)
    setCanJumpForward(forwardStackRef.current.length > 0)
  }, [])

  const resetJumpHistory = useCallback(() => {
    backStackRef.current = []
    forwardStackRef.current = []
    setCanJumpBack(false)
    setCanJumpForward(false)
  }, [])

  // Record the position jumped from so the reviewer can get back. The scroll
  // happens async after the click, so poll briefly and only record if the
  // view actually moved (ignores external links, which don't move it).
  const recordJumpIfMoved = useCallback(
    (from: number) => {
      let tries = 0
      const check = () => {
        const root = containerRef.current
        if (!root) return
        if (Math.abs(root.scrollTop - from) > JUMP_THRESHOLD) {
          backStackRef.current.push(from)
          forwardStackRef.current = []
          syncJumpNav()
        } else if (tries++ < 8) {
          window.setTimeout(check, 40)
        }
      }
      window.setTimeout(check, 40)
    },
    [containerRef, syncJumpNav],
  )

  const jumpBack = useCallback(() => {
    const root = containerRef.current
    if (!root || backStackRef.current.length === 0) return
    const target = backStackRef.current.pop() as number
    forwardStackRef.current.push(root.scrollTop)
    // Instant scroll (matches the link jump, and works with reduced-motion).
    root.scrollTo({ top: target })
    syncJumpNav()
  }, [containerRef, syncJumpNav])

  const jumpForward = useCallback(() => {
    const root = containerRef.current
    if (!root || forwardStackRef.current.length === 0) return
    const target = forwardStackRef.current.pop() as number
    backStackRef.current.push(root.scrollTop)
    root.scrollTo({ top: target })
    syncJumpNav()
  }, [containerRef, syncJumpNav])

  return {
    canJumpBack,
    canJumpForward,
    recordJumpIfMoved,
    jumpBack,
    jumpForward,
    resetJumpHistory,
  }
}
