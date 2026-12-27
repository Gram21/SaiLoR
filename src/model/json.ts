export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null
}

/** True for non-null, non-array plain JSON objects. */
export function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/**
 * Structural equality for plain JSON: object keys are order-independent,
 * array elements are order-sensitive (reordering genuinely changes meaning).
 * Exported for `src/git/merge.ts`, which needs the identical notion for
 * three-way merges — a second implementation would be a bug waiting to happen.
 */
export function deepEqualJson(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, i) => deepEqualJson(v, b[i]))
  }
  const ak = Object.keys(a as Record<string, unknown>)
  const bk = Object.keys(b as Record<string, unknown>)
  if (ak.length !== bk.length) return false
  return ak.every(
    (k) =>
      k in (b as Record<string, unknown>) &&
      deepEqualJson((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]),
  )
}

/** Unsigned 32-bit djb2 hash formatted in base 36. */
export function djb2(text: string): string {
  let h = 5381
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0
  return h.toString(36)
}
