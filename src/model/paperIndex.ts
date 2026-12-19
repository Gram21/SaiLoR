import { isDraft } from 'immer'
import type { Paper } from './project'

const cache = new WeakMap<readonly Paper[], Map<string, Paper>>()

/**
 * `papers.find((p) => p.id === id)` in O(1) for the immutable store snapshots
 * that per-field selectors scan on every store update. Immer drafts still scan
 * linearly: they can be mutated in place and callers need the draft object.
 */
export function paperById<P extends Paper>(papers: readonly P[], id: string): P | undefined {
  if (isDraft(papers)) return papers.find((p) => p.id === id)
  let byId = cache.get(papers)
  if (!byId) {
    byId = new Map()
    for (const p of papers) if (!byId.has(p.id)) byId.set(p.id, p)
    cache.set(papers, byId)
  }
  return byId.get(id) as P | undefined
}
