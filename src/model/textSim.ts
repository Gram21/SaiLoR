/**
 * Pure text normalization, lexical similarity, and DOI normalization primitives
 * shared by `model/duplicates.ts`, `model/graph.ts`, and `consolidate/similarity.ts`.
 */

/**
 * Fold away the differences nobody means: case, surrounding space, repeated
 * space, and the punctuation reviewers sprinkle differently ("RCT." vs "RCT").
 */
export function normalizeText(s: string): string {
  return s
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[.,;:!?()[\]{}"']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

// [impl->req~dat-320~1]
/** Lowercased/trimmed with a leading `https://doi.org/`, `http://dx.doi.org/`, or
 *  `doi:` stripped — CSL-JSON often carries the URL form, which would otherwise
 *  miss a match against a bare DOI. */
export function normalizeDoi(doi: string | undefined): string {
  if (!doi) return ''
  return doi
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\/(dx\.)?doi\.org\//, '')
    .replace(/^doi:\s*/, '')
}

/**
 * Levenshtein is O(len_a x len_b), and a reviewer can paste a paragraph. Past
 * this length edit distance is slow and meaningless, so `stringSimilarity`
 * falls back to word overlap only.
 */
export const LEV_MAX_LEN = 256

// [impl->req~con-180~1]
/** Edit distance, computed on a single rolling row rather than a full matrix. */
export function levenshtein(a: string, b: string): number {
  if (a === b) return 0
  if (a.length === 0) return b.length
  if (b.length === 0) return a.length

  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  const curr = new Array<number>(b.length + 1)

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost)
    }
    prev = curr.slice()
  }
  return prev[b.length]
}

/** Edit distance rescaled to 0..1, where 1 is identical. */
function levenshteinRatio(a: string, b: string): number {
  const longest = Math.max(a.length, b.length)
  if (longest === 0) return 1
  return 1 - levenshtein(a, b) / longest
}

/** Dice coefficient over two sets of tokens (title words or author surnames). */
export function diceOfSets(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (a.size === 0 || b.size === 0) return 0
  let shared = 0
  for (const w of a) if (b.has(w)) shared++
  return (2 * shared) / (a.size + b.size)
}

/** Dice coefficient over word sets: how much of the vocabulary is shared. */
export function tokenDice(a: string, b: string): number {
  const setA = new Set(a.split(' ').filter(Boolean))
  const setB = new Set(b.split(' ').filter(Boolean))
  return diceOfSets(setA, setB)
}

/**
 * Every text comparison made during one alignment, keyed on the pair of values.
 *
 * Keyed on text, not entry identity: reviewers annotating one paper repeat the
 * same short answers across entries, so the same string pair recurs often.
 * Measured on a punishing case (5 reviewers, 12 entries/node, nested groups):
 * ~2.3s of comparisons drops to ~270ms cached.
 *
 * A plain Map, deliberately: it lives only for one alignment run, so it can't
 * grow unbounded or go stale.
 */
export type TextSimCache = Map<string, number>

/**
 * Separator for the pair cache key, length-prefixed so the key is unambiguous.
 *
 * A bare separator isn't safe: any value containing it can make two different
 * pairs collide on the same key, silently reusing one pair's cached score for
 * the other (measured: identical strings then scored 0.2 instead of 1.0). NUL
 * can reach an annotation via a hand-edited project file, a paste, or PDF
 * extraction.
 */
const KEY_SEP = '\u0000'

// [impl->req~con-180~1]
/**
 * How alike two free-text answers are, 0..1. Neither measure subsumes the
 * other, so the more forgiving wins: edit distance handles typos/inflections
 * but collapses on reordering; word overlap survives reordering but misses a
 * typo in a one-word answer. Both are blind to meaning ("RCT" vs "randomised
 * trial" scores 0).
 */
export function stringSimilarity(rawA: string, rawB: string, cache?: TextSimCache): number {
  if (!cache) return computeStringSimilarity(rawA, rawB)
  // One key per unordered pair: the measure is symmetric.
  const [lo, hi] = rawA < rawB ? [rawA, rawB] : [rawB, rawA]
  const key = `${lo.length}${KEY_SEP}${lo}${hi}`
  const hit = cache.get(key)
  if (hit !== undefined) return hit
  const score = computeStringSimilarity(rawA, rawB)
  cache.set(key, score)
  return score
}

function computeStringSimilarity(rawA: string, rawB: string): number {
  const a = normalizeText(rawA)
  const b = normalizeText(rawB)
  if (a === b) return 1
  if (a === '' || b === '') return 0

  const dice = tokenDice(a, b)
  if (a.length > LEV_MAX_LEN || b.length > LEV_MAX_LEN) return dice
  return Math.max(levenshteinRatio(a, b), dice)
}
