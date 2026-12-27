import type { FieldValue } from '../model/annotations'
import type { ResolvedDef } from '../model/schema'
import { levenshtein, normalizeText, stringSimilarity, type TextSimCache } from '../model/textSim'

export { levenshtein, normalizeText, stringSimilarity, type TextSimCache }

/**
 * How alike two answers are, and how much that verdict is worth.
 *
 * `score` is 0..1. `weight` lets "agree on five fields" outrank "agree on
 * one" — averaging scores alone can't express that, since both average to 1.0.
 * Weight 0 means silence, not disagreement: a blank field must not drag a
 * match down, so only the fields both sides answered decide it.
 */
export interface Sim {
  score: number
  weight: number
}

// [impl->req~con-170~1]
/** The pair told us nothing — see {@link Sim}. */
export const NO_EVIDENCE: Sim = { score: 0, weight: 0 }

/**
 * Combine per-field verdicts into one: a weighted mean, plus the summed
 * weight so the parent verdict still knows how much evidence it rests on.
 */
export function combine(parts: Sim[]): Sim {
  let weight = 0
  let acc = 0
  for (const p of parts) {
    if (p.weight <= 0) continue
    weight += p.weight
    acc += p.score * p.weight
  }
  return weight === 0 ? NO_EVIDENCE : { score: acc / weight, weight }
}

/**
 * What the matcher maximises for one candidate pairing: score alone ignores
 * how much was compared, weight alone ignores agreement — the product favors
 * a group matching five fields over one matching a single field.
 */
export function agreementMass(sim: Sim): number {
  return sim.score * sim.weight
}

// ---------------------------------------------------------------------------
// Values
// ---------------------------------------------------------------------------

/** True when a value carries no answer, by the same rule the validator uses. */
function blank(value: FieldValue | undefined): boolean {
  return value === null || value === undefined || (typeof value === 'string' && value.trim() === '')
}

// [impl->req~con-180~1]
/**
 * How alike one field's two answers are. Type-aware, since each type fails
 * differently:
 *
 * - **enum**: compared as labels, never text — "High" and "Low" share most
 *   characters but mean the opposite, so edit distance would near-match them.
 * - **boolean**: only counts if at least one side ticked it, since every
 *   unticked box reads `false` and scoring that as agreement would swamp the
 *   real signal (same trap `annotationText` avoids for annotation search).
 * - **number**: scored by relative closeness (40 vs 41 is near-agreement, 40
 *   vs 4000 isn't).
 * - **year**: an identity, not a magnitude — 1999 and 2999 share three digits
 *   but aren't "close"; it either matches exactly or it doesn't.
 */
export function valueSimilarity(
  def: ResolvedDef,
  a: FieldValue | undefined,
  b: FieldValue | undefined,
  cache?: TextSimCache,
): Sim {
  if (def.type === 'boolean') {
    const ticked = a === true || b === true
    if (!ticked) return NO_EVIDENCE
    return { score: a === b ? 1 : 0, weight: 1 }
  }

  // One side silent: the field cannot speak to whether these are the same
  // entry, so it abstains rather than voting against.
  if (blank(a) || blank(b)) return NO_EVIDENCE

  if (def.options && def.options.length > 0) {
    return { score: normalizeText(String(a)) === normalizeText(String(b)) ? 1 : 0, weight: 1 }
  }

  if (def.type === 'year') {
    return { score: a === b ? 1 : 0, weight: 1 }
  }

  if (def.type === 'number') {
    const x = Number(a)
    const y = Number(b)
    if (!Number.isFinite(x) || !Number.isFinite(y)) return NO_EVIDENCE
    if (x === y) return { score: 1, weight: 1 }
    const scale = Math.max(Math.abs(x), Math.abs(y), 1)
    return { score: Math.max(0, 1 - Math.abs(x - y) / scale), weight: 1 }
  }

  return { score: stringSimilarity(String(a), String(b), cache), weight: 1 }
}
