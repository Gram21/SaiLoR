import type { FieldType, ResolvedDef } from '../../model/schema'
import { pruneTree, type AnnotationValueTree, type FieldValue } from '../../model/annotations'
import {
  deepEqualJson,
  type AiUsageRecord,
  type Paper,
  type Project,
  type SeatLock,
} from '../../model/project'
import { t, type MessageKey } from '../../i18n'
import { mergeMarksList, type PdfMark } from '../../model/pdfMarks'
import type { MetadataEditMode, SeatMetadata } from '../../model/metadata'
import { pdfHashOf } from '../../model/pdfFolder'
import { joinAuthors } from '../treeHelpers'
import {
  conflictId,
  extraChoice,
  merge3,
  sOrNull,
  type FieldConflict,
  type MergeNote,
} from './types'
import { makeTreeMerger } from './tree'

const eqStrict = <T,>(a: T, b: T) => a === b
const nOrNull = (v: number | undefined): FieldValue => (v === undefined ? null : v)

type PaperMetaKey = 'title' | 'pdf' | 'doi' | 'authors' | 'year' | 'venue' | 'abstract' | 'abstractFromPdf'

interface PaperMetaSpec<K extends PaperMetaKey, B = Paper[K]> {
  key: K
  label: MessageKey
  type: FieldType
  getBase: (p: Paper | undefined) => B
  eq: (a: B, b: B) => boolean
  toValue: (v: B) => Paper[K]
  toConflict: (v: B) => FieldValue
}

// Declarative table of paper metadata fields merged via merge3: keeps merge,
// conflict type/label, and fallback value in one place per field.
const PAPER_META_SPECS: readonly PaperMetaSpec<PaperMetaKey, unknown>[] = [
  {
    key: 'title',
    label: 'git.field.title',
    type: 'string',
    getBase: (p) => p?.title ?? '',
    eq: eqStrict,
    toValue: (v) => v as string,
    toConflict: (v) => v as string,
  },
  {
    key: 'pdf',
    label: 'git.field.pdfPath',
    type: 'string',
    getBase: (p) => p?.pdf ?? '',
    eq: eqStrict,
    toValue: (v) => v as string,
    toConflict: (v) => v as string,
  },
  {
    key: 'doi',
    label: 'git.field.doi',
    type: 'string',
    getBase: (p) => p?.doi,
    eq: eqStrict,
    toValue: (v) => v as string | undefined,
    toConflict: (v) => sOrNull(v as string | undefined),
  },
  {
    key: 'authors',
    label: 'git.field.authors',
    type: 'string',
    getBase: (p) => p?.authors,
    eq: deepEqualJson,
    toValue: (v) => (v as string[] | undefined) ?? [],
    toConflict: (v) => joinAuthors(v as string[] | undefined),
  },
  {
    key: 'year',
    label: 'git.field.year',
    type: 'year',
    getBase: (p) => p?.year,
    eq: eqStrict,
    toValue: (v) => v as number | undefined,
    toConflict: (v) => nOrNull(v as number | undefined),
  },
  {
    key: 'venue',
    label: 'git.field.venue',
    type: 'string',
    getBase: (p) => p?.venue,
    eq: eqStrict,
    toValue: (v) => v as string | undefined,
    toConflict: (v) => sOrNull(v as string | undefined),
  },
  {
    key: 'abstract',
    label: 'git.field.abstract',
    type: 'string',
    getBase: (p) => p?.abstract,
    eq: eqStrict,
    toValue: (v) => v as string | undefined,
    toConflict: (v) => sOrNull(v as string | undefined),
  },
  // Merged independently of `abstract`: a known gap is the reviewer picking
  // one side's abstract text with the other side's abstractFromPdf flag,
  // since the per-field conflict UI can't bundle two rows into one decision
  // (`changes.ts` does that for the commit flow).
  {
    key: 'abstractFromPdf',
    label: 'git.merge.abstractFromPdfRow',
    type: 'boolean',
    getBase: (p) => p?.abstractFromPdf,
    eq: eqStrict,
    toValue: (v) => v as boolean | undefined,
    toConflict: (v) => (v as boolean | undefined) ?? false,
  },
]

function mergeAiUsage(ours: AiUsageRecord[], theirs: AiUsageRecord[]): AiUsageRecord[] {
  const key = (r: AiUsageRecord) => `${r.provider}\0${r.model}\0${r.appliedAt}`
  const byKey = new Map<string, AiUsageRecord>()
  for (const r of [...ours, ...theirs]) byKey.set(key(r), r)
  return [...byKey.values()].sort((a, b) => {
    if (a.appliedAt !== b.appliedAt) return a.appliedAt < b.appliedAt ? -1 : 1
    const ka = key(a)
    const kb = key(b)
    return ka < kb ? -1 : ka > kb ? 1 : 0
  })
}

/**
 * `Paper.equal` is a set spelled as an array. A boolean has only two values, so
 * `merge3` always takes its `eq(ours, theirs)` branch — a field marked equal
 * here can never conflict.
 */
export function mergeEqual(base: string[] | undefined, ours: string[], theirs: string[]): string[] {
  const bSet = new Set(base ?? [])
  const oSet = new Set(ours)
  const tSet = new Set(theirs)
  // [impl->req~git-250~1]
  const all = new Set([...(base ?? []), ...ours, ...theirs])
  // [impl->req~git-250~1]
  const out: string[] = []
  for (const p of all) {
    const m = merge3<boolean>(bSet.has(p), oSet.has(p), tSet.has(p), (a, b) => a === b)
    if (m?.value) out.push(p)
  }
  return out
}

function reviewMetadataField(m: Record<string, SeatMetadata>): { reviewMetadata?: Record<string, SeatMetadata> } {
  return Object.keys(m).length > 0 ? { reviewMetadata: m } : {}
}

export function metadataEditField(mode: MetadataEditMode | undefined): { metadataEdit?: MetadataEditMode } {
  return mode && mode !== 'off' ? { metadataEdit: mode } : {}
}

/**
 * Merge the recorded entry matching, one node at a time — merging the whole
 * map as one value would make two consolidators who touched different nodes
 * look like they'd disagreed.
 *
 * A node matched differently on both sides silently keeps *ours*, no
 * `FieldConflict`: this is a derived claim, not something a reviewer said, the
 * losing side is recoverable by reopening Consolidation, and there's no
 * canonical path to raise a conflict on it by.
 */
// [impl->req~git-580~1]
function mergePerKey<T>(
  base: Record<string, T> | undefined,
  ours: Record<string, T>,
  theirs: Record<string, T>,
): Record<string, T> {
  const out: Record<string, T> = {}
  for (const name of new Set([...Object.keys(ours), ...Object.keys(theirs)])) {
    const merged = merge3(base?.[name], ours[name], theirs[name], deepEqualJson)
    const value = merged ? merged.value : ours[name]
    if (value !== undefined) out[name] = value
  }
  return out
}

/** `mergeEqual`'s set-union shape, per reviewer key: same
 *  keep-the-declaration tiebreak as `finished` above, applied to each seat. */
function mergeReviewsFinished(
  base: Record<string, boolean> | undefined,
  ours: Record<string, boolean>,
  theirs: Record<string, boolean>,
): Record<string, boolean> {
  const keys = new Set([...Object.keys(base ?? {}), ...Object.keys(ours), ...Object.keys(theirs)])
  const out: Record<string, boolean> = {}
  for (const k of keys) {
    const m = merge3<boolean>(base?.[k] === true, ours[k] === true, theirs[k] === true, (a, b) => a === b)
    if (m?.value ?? true) out[k] = true
  }
  return out
}

// [impl->req~git-590~1]
function mergeReviewsLock(
  base: Record<string, SeatLock> | undefined,
  ours: Record<string, SeatLock>,
  theirs: Record<string, SeatLock>,
): Record<string, SeatLock> {
  const out: Record<string, SeatLock> = {}
  for (const k of new Set([...Object.keys(ours), ...Object.keys(theirs)])) {
    const m = merge3(base?.[k], ours[k], theirs[k], deepEqualJson)
    const value = m ? m.value : !ours[k]?.finishedAt && theirs[k]?.finishedAt ? theirs[k] : ours[k]
    if (value) out[k] = value
  }
  return out
}

// [impl->req~git-590~1]
function lockedSeatsFinished(
  reviewsFinished: Record<string, boolean>,
  reviewsLock: Record<string, SeatLock>,
): { reviewsFinished: Record<string, boolean>; reviewsLock?: Record<string, SeatLock> } {
  const locked = Object.keys(reviewsLock).filter((k) => reviewsLock[k].finishedAt)
  if (Object.keys(reviewsLock).length === 0) return { reviewsFinished }
  return {
    reviewsFinished: { ...reviewsFinished, ...Object.fromEntries(locked.map((k) => [k, true])) },
    reviewsLock,
  }
}

/** Same union-by-reviewer-key shape as the `reviews` loop, then a per-reviewer `mergeMarksList`. */
function mergeReviewMarks(
  ours: Record<string, PdfMark[]>,
  theirs: Record<string, PdfMark[]>,
): Record<string, PdfMark[]> {
  const keys = new Set([...Object.keys(ours), ...Object.keys(theirs)])
  const out: Record<string, PdfMark[]> = {}
  for (const k of keys) {
    const merged = mergeMarksList(ours[k] ?? [], theirs[k] ?? [])
    if (merged.length > 0) out[k] = merged
  }
  return out
}

function mergePaper(
  schema: ResolvedDef[],
  base: Paper | undefined,
  ours: Paper,
  theirs: Paper,
  conflicts: FieldConflict[],
  notes: MergeNote[],
  refusals: string[],
): Paper {
  const meta: Record<string, unknown> = {}
  for (const spec of PAPER_META_SPECS) {
    const bv = spec.getBase(base)
    const ov = ours[spec.key]
    const tv = theirs[spec.key]
    const m = merge3(bv, ov, tv, spec.eq)
    meta[spec.key] = m ? spec.toValue(m.value) : ov
    if (!m) {
      conflicts.push({
        id: conflictId(ours.id, { kind: 'paper' }, spec.key),
        paperId: ours.id,
        paperTitle: ours.title,
        tree: { kind: 'paper' },
        canonical: spec.key,
        label: t(spec.label),
        type: spec.type,
        base: spec.toConflict(bv),
        ours: spec.toConflict(ov),
        theirs: spec.toConflict(tv),
      })
    }
  }

  const extraKeys = new Set([
    ...Object.keys(base?.extra ?? {}),
    ...Object.keys(ours.extra),
    ...Object.keys(theirs.extra),
  ])
  const extra: Record<string, unknown> = {}
  for (const k of extraKeys) {
    const m = merge3<unknown>(base?.extra[k], ours.extra[k], theirs.extra[k], deepEqualJson)
    if (!m) {
      conflicts.push(extraChoice(ours.id, ours.title, { kind: 'paper' }, k, ours.extra[k], theirs.extra[k]))
      if (ours.extra[k] !== undefined) extra[k] = ours.extra[k]
      continue
    }
    if (m.value !== undefined) extra[k] = m.value
  }

  const title = meta.title as string
  const mergeTree = makeTreeMerger(ours.id, title, conflicts, notes, refusals)
  const annotations = mergeTree(
    schema,
    { kind: 'annotations' },
    base?.annotations,
    ours.annotations,
    theirs.annotations,
    [],
  )

  // A reviewer's tree is only deleted when both sides dropped it. Lowering
  // `config.reviewers` on one side just hides it (same rule `normalizeReviews`
  // applies on load), it must not delete it.
  const reviewKeys = new Set([
    ...Object.keys(base?.reviews ?? {}),
    ...Object.keys(ours.reviews),
    ...Object.keys(theirs.reviews),
  ])
  const reviews: Record<string, AnnotationValueTree> = {}
  for (const k of reviewKeys) {
    const bT = base?.reviews[k]
    const oT = ours.reviews[k]
    const tT = theirs.reviews[k]
    if (!oT && !tT) continue
    if (!oT) {
      reviews[k] = tT!
      continue
    }
    if (!tT) {
      reviews[k] = oT
      continue
    }
    reviews[k] = mergeTree(schema, { kind: 'review', reviewer: k }, bT, oT, tT, [])
  }

  return {
    id: ours.id,
    title,
    authors: meta.authors as string[],
    doi: meta.doi as string | undefined,
    year: meta.year as number | undefined,
    venue: meta.venue as string | undefined,
    abstract: meta.abstract as string | undefined,
    abstractFromPdf: meta.abstractFromPdf as boolean | undefined,
    pdf: meta.pdf as string,
    annotations,
    reviews,
    aiUsage: mergeAiUsage(ours.aiUsage, theirs.aiUsage),
    equal: mergeEqual(base?.equal, ours.equal, theirs.equal),
    alignment: mergePerKey(base?.alignment, ours.alignment, theirs.alignment),
    // Not merged: it records what *this* checkout's Consolidation seat last
    // ran against. Keeping ours means a merge that brought in reviewer edits
    // reads as stale and prompts, which is the right outcome; taking theirs
    // could mark work this side never saw as already consolidated.
    consolidationSync: ours.consolidationSync,
    marks: mergeMarksList(ours.marks, theirs.marks),
    reviewMarks: mergeReviewMarks(ours.reviewMarks, theirs.reviewMarks),
    // Plain 3-way merge, falling back to `true` on genuine divergence (same
    // keep-over-drop asymmetry as `mergePapers`). Not a `FieldConflict`: this
    // isn't in a tree or addressable by a canonical path.
    finished:
      merge3<boolean>(base?.finished ?? false, ours.finished, theirs.finished, (a, b) => a === b)
        ?.value ?? true,
    ...lockedSeatsFinished(
      mergeReviewsFinished(base?.reviewsFinished, ours.reviewsFinished, theirs.reviewsFinished),
      mergeReviewsLock(base?.reviewsLock, ours.reviewsLock ?? {}, theirs.reviewsLock ?? {}),
    ),
    ...reviewMetadataField(mergePerKey(base?.reviewMetadata, ours.reviewMetadata ?? {}, theirs.reviewMetadata ?? {})),
    extra,
  }
}

/**
 * Whether a paper is unchanged for merge purposes, compared in the shape
 * `serializeProject` would write so an in-memory-only difference (a padded
 * instance, key order) isn't mistaken for an edit.
 */
function canonicalPaper(schema: ResolvedDef[], p: Paper) {
  return {
    id: p.id,
    title: p.title,
    authors: p.authors,
    doi: p.doi,
    year: p.year,
    venue: p.venue,
    abstract: p.abstract,
    abstractFromPdf: p.abstractFromPdf,
    pdf: p.pdf,
    annotations: pruneTree(schema, p.annotations),
    reviews: Object.fromEntries(Object.entries(p.reviews).map(([k, v]) => [k, pruneTree(schema, v)])),
    aiUsage: p.aiUsage,
    // A set; JSON just has no way to say so.
    equal: [...p.equal].sort(),
    alignment: p.alignment,
    // Sorted by id: this is an equality check, not the merge itself, and mark
    // order carries no meaning worth a false "changed".
    marks: [...p.marks].sort((a, b) => a.id.localeCompare(b.id)),
    reviewMarks: Object.fromEntries(
      Object.entries(p.reviewMarks).map(([k, v]) => [k, [...v].sort((a, b) => a.id.localeCompare(b.id))]),
    ),
    finished: p.finished,
    // Only the `true` keys, matching `serializeProject`: an explicit `false`
    // and an absent key are the same state (see `parseReviewsFinished`).
    reviewsFinished: Object.fromEntries(
      Object.keys(p.reviewsFinished)
        .filter((k) => p.reviewsFinished[k])
        .sort()
        .map((k) => [k, true]),
    ),
    reviewsLock: p.reviewsLock ?? {},
    reviewMetadata: p.reviewMetadata ?? {},
    extra: p.extra,
  }
}

function paperUnchanged(schema: ResolvedDef[], a: Paper, b: Paper): boolean {
  return deepEqualJson(canonicalPaper(schema, a), canonicalPaper(schema, b))
}

/**
 * Papers by id: ours' own order, then the papers only theirs has, in theirs' order.
 *
 * Removal asymmetry: a paper deleted on one side but changed on the other is
 * kept, with a note, never deleted — a kept paper nobody wanted is one click
 * from gone, but annotated work a merge deleted is gone for good. Deletion
 * only goes through when both sides agree (untouched on the side that kept it).
 */
export function mergePapers(
  schema: ResolvedDef[],
  base: Project | null,
  ours: Project,
  theirs: Project,
  conflicts: FieldConflict[],
  notes: MergeNote[],
  refusals: string[],
): Paper[] {
  const baseById = new Map((base?.papers ?? []).map((p) => [p.id, p]))
  const oursById = new Map(ours.papers.map((p) => [p.id, p]))
  const theirsById = new Map(theirs.papers.map((p) => [p.id, p]))

  // [impl->req~git-600~1]
  const theirsAddedByHash = new Map<string, Paper>()
  for (const p of theirs.papers) {
    const h = pdfHashOf(p)
    if (h && !baseById.has(p.id) && !oursById.has(p.id) && !theirsAddedByHash.has(h)) theirsAddedByHash.set(h, p)
  }
  const samePdf = new Map<string, Paper>()
  for (const p of ours.papers) {
    const h = pdfHashOf(p)
    const th = h ? theirsAddedByHash.get(h) : undefined
    if (th && !baseById.has(p.id) && !theirsById.has(p.id)) {
      samePdf.set(p.id, th)
      theirsAddedByHash.delete(h!)
    }
  }
  const matchedTheirs = new Set([...samePdf.values()].map((p) => p.id))

  const order = [
    ...ours.papers.map((p) => p.id),
    ...theirs.papers.filter((p) => !oursById.has(p.id) && !matchedTheirs.has(p.id)).map((p) => p.id),
  ]

  const out: Paper[] = []
  for (const id of order) {
    const b = baseById.get(id)
    const o = oursById.get(id)
    const th = theirsById.get(id)

    const twin = samePdf.get(id)
    if (o && twin) {
      out.push(mergePaper(schema, undefined, { ...o, id: twin.id }, twin, conflicts, notes, refusals))
      notes.push({ kind: 'paper-same-pdf', message: t('git.merge.paperSamePdf', { title: twin.title, id: twin.id }) })
      continue
    }

    if (o && !th) {
      if (!b) {
        out.push(o)
        notes.push({ kind: 'paper-added-local', message: t('git.merge.paperAddedLocal', { title: o.title }) })
      } else if (paperUnchanged(schema, b, o)) {
        notes.push({
          kind: 'paper-removed-remote',
          message: t('git.merge.paperRemovedRemote', { title: o.title }),
        })
      } else {
        out.push(o)
        notes.push({
          kind: 'paper-kept',
          message: t('git.merge.paperKeptLocal', { title: o.title }),
        })
      }
      continue
    }

    if (th && !o) {
      if (!b) {
        out.push(th)
        notes.push({ kind: 'paper-added-remote', message: t('git.merge.paperAddedRemote', { title: th.title }) })
      } else if (paperUnchanged(schema, b, th)) {
        notes.push({
          kind: 'paper-removed-local',
          message: t('git.merge.paperRemovedLocal', { title: th.title }),
        })
      } else {
        out.push(th)
        notes.push({
          kind: 'paper-kept',
          message: t('git.merge.paperKeptRemote', { title: th.title }),
        })
      }
      continue
    }

    if (o && th) out.push(mergePaper(schema, b, o, th, conflicts, notes, refusals))
  }
  return out
}
