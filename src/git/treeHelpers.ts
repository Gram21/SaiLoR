import type { ResolvedDef } from '../model/schema'
import { emptyValue, type AnnotationValueTree, type FieldValue, type InstanceNode } from '../model/annotations'
import type { Paper, Project } from '../model/project'
import { resolvePath, type RawSeg } from '../model/paths'
import { parseYear } from '../model/year'

/**
 * Shared annotation-tree and paper-metadata helpers used by both local change
 * review (`changes.ts`) and three-way merge (`merge/`).
 */

/**
 * One field's value at one revision, with an absent slot read as `emptyValue`.
 * Required for correctness: `pruneTree` drops trailing empty instances on
 * save, so "exists but empty" and "not there" are the same state on disk.
 */
export function valueAt(def: ResolvedDef, inst: InstanceNode | undefined): FieldValue {
  return inst && 'value' in inst ? (inst.value ?? emptyValue(def.type)) : emptyValue(def.type)
}

export function arrOf(tree: AnnotationValueTree | undefined, name: string): InstanceNode[] {
  const raw = tree?.[name]
  return Array.isArray(raw) ? raw : []
}

/**
 * Defensive, non-throwing walk to the container tree addressed by `path` —
 * skips missing slots instead of throwing when a path addresses a changed schema.
 */
export function containerAtOrNull(
  root: AnnotationValueTree,
  path: readonly RawSeg[],
): AnnotationValueTree | null {
  let tree: AnnotationValueTree | undefined = root
  for (const seg of path) {
    const inst: InstanceNode | undefined = tree?.[seg.name]?.[seg.index]
    if (!inst?.children) return null
    tree = inst.children
  }
  return tree ?? null
}

export function valueToString(v: FieldValue): string {
  return v === null || v === undefined ? '' : String(v)
}

/** Matches `editorStore.ts`'s authors round-trip so resolved/composed values read back identically. */
export function joinAuthors(authors: string[] | undefined): string {
  return (authors ?? []).join(', ')
}

export function splitAuthors(text: string): string[] {
  return text
    .split(',')
    .map((a) => a.trim())
    .filter(Boolean)
}

export function writeAnnotationValue(
  draft: Project,
  paperId: string,
  tree: { kind: 'annotations' } | { kind: 'review'; reviewer: string },
  canonical: string,
  value: FieldValue,
): void {
  const paper = draft.papers.find((p) => p.id === paperId)
  if (!paper) return
  const root = tree.kind === 'review' ? paper.reviews[tree.reviewer] : paper.annotations
  if (!root) return
  const resolved = resolvePath(draft.schema, canonical)
  if (!resolved) return // the schema no longer has this field — nothing safe to write
  const container = containerAtOrNull(root, resolved.path)
  if (!container) return
  const inst = container[resolved.name]?.[resolved.index]
  if (!inst) return
  inst.value = value
}

export function writePaperMeta(
  paper: Paper,
  canonical: string,
  value: FieldValue,
  opts?: { writeAbstractFromPdf?: boolean },
): void {
  switch (canonical) {
    case 'title':
      paper.title = valueToString(value)
      break
    case 'pdf':
      paper.pdf = valueToString(value)
      break
    case 'authors':
      paper.authors = splitAuthors(valueToString(value))
      break
    case 'year':
      // `parseYear` handles a value already shaped as a number (the ordinary
      // case) and a stringified one (a stale/hand-built decision) identically.
      paper.year = parseYear(value)
      break
    case 'venue': {
      const s = valueToString(value).trim()
      paper.venue = s || undefined
      break
    }
    case 'doi': {
      const s = valueToString(value).trim()
      paper.doi = s || undefined
      break
    }
    case 'abstract': {
      const s = valueToString(value).trim()
      paper.abstract = s || undefined
      break
    }
    case 'abstractFromPdf':
      if (opts?.writeAbstractFromPdf) {
        paper.abstractFromPdf = value === true ? true : undefined
      }
      break
  }
}
