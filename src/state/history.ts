const HISTORY_LIMIT = 100

/** Push a pre-mutation snapshot onto the undo stack and clear the redo stack. */
export function pushPast<T>(s: { past: T[]; future: T[] }, snap: T): void {
  s.past.push(snap)
  if (s.past.length > HISTORY_LIMIT) s.past.shift()
  s.future = []
}

/** Move one step backward ('undo') or forward ('redo'), pushing `current` onto
 *  the opposite stack (capped at `HISTORY_LIMIT`) and returning the target entry. */
export function stepHistory<T>(
  s: { past: T[]; future: T[] },
  direction: 'undo' | 'redo',
  current: T,
): T | undefined {
  if (direction === 'undo') {
    const entry = s.past.pop()
    if (entry === undefined) return undefined
    s.future.unshift(current)
    if (s.future.length > HISTORY_LIMIT) s.future.pop()
    return entry
  }
  const entry = s.future.shift()
  if (entry === undefined) return undefined
  s.past.push(current)
  if (s.past.length > HISTORY_LIMIT) s.past.shift()
  return entry
}
