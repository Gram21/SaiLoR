import type { FieldType } from '../../model/schema'
import type { FieldValue } from '../../model/annotations'
import type { Project } from '../../model/project'
import { t, type MessageKey } from '../../i18n'

/** Which tree inside the project a conflicted value lives in. */
export type MergeTree =
  | { kind: 'project' } // the project's own top-level fields
  | { kind: 'paper' } // one paper's metadata (title, pdf, doi, authors, year, venue, abstract, abstractFromPdf)
  | { kind: 'annotations' } // the single / consolidated tree
  | { kind: 'review'; reviewer: string } // one numbered reviewer's own tree
  | { kind: 'schema' } // one node of the annotation schema

// [impl->req~git-280~1]
export interface FieldConflict {
  /** Stable identity — the resolution map's key and the row's React key. */
  id: string
  /** '' for a `{kind:'project'}` conflict, which belongs to no paper. */
  paperId: string
  paperTitle: string
  tree: MergeTree
  /** "Findings[1]/Claim" for an annotation field; the bare key ("title",
   *  "authors") for a paper/project-level one. */
  canonical: string
  /** What the row shows: "Findings #2 › Claim", "Title", "Authors". */
  label: string
  /** How the middle control renders. Everything outside an annotation tree
   *  (title, pdf, doi, authors) is rendered as a plain string. `'choice'` is a
   *  value no row can edit (a reasons list, a condition, a whole record): the
   *  reviewer picks a side, `ours`/`theirs` hold `'ours'`/`'theirs'`, and
   *  `payload` the values themselves. */
  type: FieldType | 'choice'
  options?: string[]
  base: FieldValue
  /** The local value. Also what `merged` holds until the conflict is resolved. */
  ours: FieldValue
  theirs: FieldValue
  /** For `'choice'`: what each side's value is, in words. */
  oursText?: string
  theirsText?: string
  payload?: { ours: unknown; theirs: unknown }
}

export type MergeNoteKind =
  | 'paper-added-local'
  | 'paper-added-remote'
  | 'paper-same-pdf'
  | 'paper-removed-local'
  | 'paper-removed-remote'
  | 'paper-kept'
  | 'schema-remote'
  | 'reviewers-remote'
  | 'screening-remote'
  | 'repeatable-additions-kept'
  | 'orphans-kept-ours'
  | 'schema-removed-answers'

export interface MergeNote {
  kind: MergeNoteKind
  message: string
}

// [impl->req~git-240~1]
export type MergeOutcome =
  | { kind: 'merged'; merged: Project; conflicts: FieldConflict[]; notes: MergeNote[] }
  | { kind: 'refused'; reason: string; details: string[] }

/** conflict id -> the reviewer's chosen final value. */
export type Resolutions = Record<string, FieldValue>

/**
 * The whole merge rule in four lines: fields you changed can't be overwritten
 * by a remote that didn't touch them, and vice versa. Returns `null` only
 * when both sides changed the value to different things — the one case a
 * person has to resolve.
 */
export function merge3<T>(
  base: T,
  ours: T,
  theirs: T,
  eq: (a: T, b: T) => boolean,
): { value: T } | null {
  if (eq(ours, theirs)) return { value: ours }
  if (eq(base, ours)) return { value: theirs }
  if (eq(base, theirs)) return { value: ours }
  return null
}

function treeKey(tree: MergeTree): string {
  return tree.kind === 'review' ? `reviews/${tree.reviewer}` : tree.kind
}

/**
 * One conflict's identity. `JSON.stringify` of the three parts rather than a
 * joined string, since a paper id or field path could contain the separator
 * and collide.
 */
export function conflictId(paperId: string, tree: MergeTree, canonical: string): string {
  return JSON.stringify([paperId, treeKey(tree), canonical])
}

// [impl->req~git-500~1]
/** What a row says about where the field lives. Blank for a single-reviewer
 *  project's one tree — there is nothing to disambiguate. */
export function treeLabel(tree: MergeTree, reviewers: number): string {
  switch (tree.kind) {
    case 'project':
      return t('git.merge.tree.project')
    case 'schema':
      return t('git.merge.tree.schema')
    case 'paper':
      return t('git.merge.tree.paper')
    case 'annotations':
      return reviewers > 1 ? t('git.merge.tree.consolidation') : ''
    case 'review':
      return t('git.merge.tree.reviewer', { reviewer: tree.reviewer })
  }
}

export function sOrNull(v: string | undefined): FieldValue {
  return v === undefined ? null : v
}

/** A key SaiLoR does not know, changed on both sides: kept verbatim, so the
 *  reviewer picks whose. */
export function extraChoice(
  paperId: string,
  paperTitle: string,
  tree: MergeTree,
  key: string,
  ours: unknown,
  theirs: unknown,
): FieldConflict {
  const describe = (v: unknown) => (v === undefined ? t('git.merge.notSet') : JSON.stringify(v))
  const canonical = `extra.${key}`
  return {
    id: conflictId(paperId, tree, canonical),
    paperId,
    paperTitle,
    tree,
    canonical,
    label: `"${key}"`,
    type: 'choice',
    base: null,
    ours: 'ours',
    theirs: 'theirs',
    oursText: describe(ours),
    theirsText: describe(theirs),
    payload: { ours, theirs },
  }
}

export const PROTOCOL_KEYS = ['researchQuestions', 'searchStrings', 'databases', 'searchDate', 'notes'] as const
export const PROTOCOL_LABELS: Record<(typeof PROTOCOL_KEYS)[number], MessageKey> = {
  researchQuestions: 'git.merge.protocol.researchQuestions',
  searchStrings: 'git.merge.protocol.searchStrings',
  databases: 'git.merge.protocol.databases',
  searchDate: 'git.merge.protocol.searchDate',
  notes: 'git.merge.protocol.notes',
}
