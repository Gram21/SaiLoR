import { z } from 'zod'
import {
  projectSchema,
  resolveSchema,
  SchemaError,
  compactVisibleIf,
  gateOn,
  isConditionGroup,
  type AnnotationDef,
  type FieldType,
  type VisibleCondition,
  type VisibleIfEntry,
  type VisibleIfSpec,
  type ScreeningConfig,
} from '../model/schema'
import { instanceHoldsAnswer } from '../model/annotations'
import { pdfHintFileName, type RefEntry } from '../model/references'
import {
  parseProvenance,
  parseProtocol,
  parseSchemaInfo,
  KNOWN_ROOT_KEYS,
  type Project,
  type ProjectProvenance,
  type ProjectProtocol,
} from '../model/project'
import { classifyImport, type DupRecord, type DupVerdict } from '../model/duplicates'
import { paperIdProblem, paperIdsCollide } from '../model/paperId'
import { parseYear } from '../model/year'
import { parseMetadataEditMode, type MetadataEditMode } from '../model/metadata'
import { paperIdFromName, parsePdfFolder, titleFromName } from '../model/pdfFolder'
import type { OpenedProject, ProjectLocation, SaveHandle } from '../platform'
import { DEFAULT_SCREENING_REASONS, screeningSchemaDefs } from '../screening/schema'
import { screeningReason, screeningStatus } from '../screening/status'
import { t, tp } from '../i18n'
import { parseSchemaHistory, parseSchemaVersion, type SchemaHistoryEntry } from '../model/schemaVersion'
import { parseStrictConfig, strictConfigJson, type StrictConfig } from '../model/strict'
import { cleanPromptOverrides, parsePromptOverrides, type PromptOverrides } from '../model/promptOverrides'

/** Pure types, tree transforms, validation, serialization, and import helpers
 *  for `editorStore.ts`. */

/** A schema node in the editor. `group` means "no `type`" — a name-only
 *  sub-tree. The rest is `FieldType`, imported so it can't drift from the
 *  model layer's own set of types. */
export type EditorNodeKind = 'group' | FieldType

export interface EditorNode {
  /** Client-side id, stable across renders. Used for React keys and drag/drop. */
  uid: string
  name: string
  kind: EditorNodeKind
  min: number
  /** null = unbounded. */
  max: number | null
  description: string
  /** Enum values; only meaningful when kind === 'string'. */
  options: string[]
  /** The reviewer must fill this field in; meaningless on a group. */
  required: boolean
  /** Gate on this node's visibility, or null for "always visible" — see
   *  `AnnotationDef.visibleIf`. Always the expanded spec form, even for a
   *  bare-name shorthand file; `toAnnotationDefs` compacts it back on save. */
  visibleIf: VisibleIfSpec | null
  /** No two entries may hold the same answer; only written for a repeatable node. */
  unique?: boolean
  /** Child uids that decide equality for `unique`; absent or empty means every child. */
  uniqueBy?: string[]
  children: EditorNode[]
  collapsed: boolean
}

export interface EditorPaper {
  uid: string
  id: string
  title: string
  /** Comma-separated in the UI; split on save. */
  authors: string
  doi: string
  /** Free text, parsed to `Paper.year`'s number (or dropped) at
   *  `buildProjectJson`. Never a number in the editor: a mid-typed "202"
   *  would otherwise fight a numeric input's own ideas about partial numbers. */
  year: string
  /** See `Paper.venue`. */
  venue: string
  /** What screening reads when there is no PDF attached. */
  abstract: string
  /** The relative path written to the JSON. */
  pdf: string
  /** Absolute source path (desktop only) so `pdf` can be re-derived if the JSON moves. */
  sourcePath?: string
  /** Preserved verbatim when editing an existing file. */
  annotations?: unknown
  /** True when `abstract` came from the PDF-text heuristic (`addPickedPdfs`)
   *  rather than a reference file or typing — see `Paper.abstractFromPdf`.
   *  Cleared once a reference import provides a real one (`fillFromRef`). */
  abstractFromPdf?: boolean
  extra?: Record<string, unknown>
}

export interface EditorError {
  message: string
  details: string[]
}

/** Where a node is dropped relative to the target. */
export type DropPosition = 'before' | 'after' | 'inside'

let uidCounter = 0
export const nextUid = () => `n${uidCounter++}`

export function makeNode(): EditorNode {
  return {
    uid: nextUid(),
    name: '',
    kind: 'string',
    min: 1,
    max: 1,
    description: '',
    options: [],
    required: false,
    visibleIf: null,
    children: [],
    collapsed: false,
  }
}

// ---------------------------------------------------------------------------
// Conversion between the editor tree and the on-disk AnnotationDef shape
// ---------------------------------------------------------------------------

/** Deep copy of a gate, so the editor's draft never aliases the parsed file's
 *  objects (immer freezes them, and the dialog edits in place). */
function cloneSpec(spec: VisibleIfSpec): VisibleIfSpec {
  return {
    mode: spec.mode,
    conditions: spec.conditions.map((entry) =>
      isConditionGroup(entry)
        ? cloneSpec(entry)
        : // `equals` copied too, not aliased — same reason as cloneSpec itself.
          { field: entry.field, ...(entry.equals ? { equals: [...entry.equals] } : {}) },
    ),
  }
}

/** Drop a gate that says nothing: blank field names, and the whole thing once
 *  no condition is left. Mirrors `resolveSchema`, which drops unresolvable
 *  conditions on load — this just keeps them out of the file to begin with. */
function cleanVisibleIf(spec: VisibleIfSpec | null): VisibleIfSpec | null {
  if (!spec) return null
  const conditions: VisibleIfEntry[] = []
  for (const entry of spec.conditions) {
    if (isConditionGroup(entry)) {
      // An empty nested group says nothing either — same rule, one level down.
      const nested = cleanVisibleIf(entry)
      if (nested) conditions.push(nested)
      continue
    }
    const field = entry.field.trim()
    if (field !== '') conditions.push({ ...entry, field })
  }
  return conditions.length > 0 ? { mode: spec.mode, conditions } : null
}

// [impl->req~edt-100~1]
/** Editor tree → the compact AnnotationDef[] written to `config.schema`. */
export function toAnnotationDefs(nodes: EditorNode[]): AnnotationDef[] {
  return nodes.map((n) => {
    const def: AnnotationDef = { name: n.name.trim() }
    if (n.kind !== 'group') def.type = n.kind
    if (n.min !== 1) def.min = n.min
    if (n.max !== 1) def.max = n.max
    const desc = n.description.trim()
    if (desc) def.description = desc
    const opts = n.options.map((o) => o.trim()).filter(Boolean)
    if (n.kind === 'string' && opts.length > 0) def.options = opts
    // Never written for a boolean: a checkbox is never empty, so `required`
    // is a no-op there — matches `resolveSchema`, which drops it on load too.
    if (n.kind !== 'group' && n.kind !== 'boolean' && n.required) def.required = true
    const vis = cleanVisibleIf(n.visibleIf)
    if (vis) def.visibleIf = compactVisibleIf(vis)
    if (n.unique && n.max !== 1) {
      def.unique = true
      const by = n.children.filter((c) => n.uniqueBy?.includes(c.uid)).map((c) => c.name.trim())
      if (by.length > 0) def.uniqueBy = by
    }
    if (n.children.length > 0) def.children = toAnnotationDefs(n.children)
    return def
  })
}

// [impl->req~edt-100~1]
/** AnnotationDef[] from an existing file → editor tree (assigning uids). */
export function fromAnnotationDefs(defs: AnnotationDef[]): EditorNode[] {
  return defs.map((d) => {
    const children = d.children ? fromAnnotationDefs(d.children) : []
    const uniqueBy = children.filter((c) => d.uniqueBy?.includes(c.name)).map((c) => c.uid)
    return {
      uid: nextUid(),
      name: d.name,
      kind: (d.type ?? 'group') as EditorNodeKind,
      min: d.min ?? 1,
      max: d.max === undefined ? 1 : d.max,
      description: d.description ?? '',
      options: d.options ? [...d.options] : [],
      required: d.required ?? false,
      visibleIf:
        d.visibleIf === undefined
          ? null
          : typeof d.visibleIf === 'string'
            ? gateOn(d.visibleIf)
            : cloneSpec(d.visibleIf),
      ...(d.unique ? { unique: true } : {}),
      ...(uniqueBy.length > 0 ? { uniqueBy } : {}),
      children,
      collapsed: false,
    }
  })
}

// ---------------------------------------------------------------------------
// Tree helpers (pure, exported for tests)
// ---------------------------------------------------------------------------

export function findAndRemove(nodes: EditorNode[], uid: string): EditorNode | null {
  for (let i = 0; i < nodes.length; i++) {
    if (nodes[i].uid === uid) return nodes.splice(i, 1)[0]
    const found = findAndRemove(nodes[i].children, uid)
    if (found) return found
  }
  return null
}

export function findNode(nodes: EditorNode[], uid: string): EditorNode | null {
  for (const n of nodes) {
    if (n.uid === uid) return n
    const found = findNode(n.children, uid)
    if (found) return found
  }
  return null
}

/**
 * The names from the schema root down to `uid`, which is the path answers are
 * stored under — or null if the uid is not in the tree.
 */
export function nodePathNames(nodes: EditorNode[], uid: string): string[] | null {
  for (const n of nodes) {
    if (n.uid === uid) return [n.name]
    const below = nodePathNames(n.children, uid)
    if (below) return [n.name, ...below]
  }
  return null
}

// [impl->req~edt-30~1]
/** The uid of `uid`'s parent, or null at the root. Distinguishes a reorder
 *  (same parent) from a re-parenting (answer path changes, orphaning answers). */
export function parentUidOf(nodes: EditorNode[], uid: string, parent: string | null = null): string | null | undefined {
  for (const n of nodes) {
    if (n.uid === uid) return parent
    const below = parentUidOf(n.children, uid, n.uid)
    if (below !== undefined) return below
  }
  return undefined
}

/**
 * The field a gate condition on `node` resolves to, by `resolveVisibleIf`'s
 * lookup order: a sibling, then an ancestor (both by bare name), then an
 * absolute path outside the node's own subtree. `bare` tells which kind of
 * reference it was.
 */
function gateTarget(
  nodes: EditorNode[],
  node: EditorNode,
  siblings: EditorNode[],
  chain: EditorNode[],
  field: string,
): { target: EditorNode; bare: boolean } | undefined {
  if (field === node.name) return undefined
  const sib = siblings.find((x) => x.uid !== node.uid && x.name === field && x.kind !== 'group')
  if (sib) return { target: sib, bare: true }
  const anc = chain.find((a) => a.name === field && a.kind !== 'group')
  if (anc) return { target: anc, bare: true }
  const own = [...chain.map((a) => a.name), node.name].join('/')
  if (field === own || field.startsWith(`${own}/`)) return undefined
  let level = nodes
  let found: EditorNode | undefined
  for (const seg of field.split('/')) {
    found = level.find((x) => x.name === seg)
    if (!found) return undefined
    level = found.children
  }
  return found !== undefined && found.kind !== 'group' ? { target: found, bare: false } : undefined
}

/** Every leaf condition of every gate in the tree, with how it resolves. */
function gateConditions(
  nodes: EditorNode[],
): { owner: EditorNode; cond: VisibleCondition; hit: ReturnType<typeof gateTarget> }[] {
  const out: ReturnType<typeof gateConditions> = []
  const leaves = (spec: VisibleIfSpec): VisibleCondition[] =>
    spec.conditions.flatMap((e) => (isConditionGroup(e) ? leaves(e) : [e]))
  const walk = (level: EditorNode[], chain: EditorNode[]) => {
    for (const node of level) {
      if (node.visibleIf) {
        for (const cond of leaves(node.visibleIf)) {
          out.push({ owner: node, cond, hit: gateTarget(nodes, node, level, chain, cond.field) })
        }
      }
      walk(node.children, [...chain, node])
    }
  }
  walk(nodes, [])
  return out
}

/**
 * Visibility conditions that name a field the node can no longer watch — the
 * field was removed, or moved out of reach. Maps the gated node's uid to the
 * offending `field` strings; absent when all of its conditions still resolve.
 */
export function brokenGateFields(nodes: EditorNode[]): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const { owner, cond, hit } of gateConditions(nodes)) {
    if (!hit) out.set(owner.uid, [...(out.get(owner.uid) ?? []), cond.field])
  }
  return out
}

/**
 * After `uid` was renamed from `from`, point every gate condition that watched
 * it — or a field beneath it, by absolute path — at the new name. Resolution
 * runs against the old name, so a condition that was already broken stays so.
 */
export function renameGateRefs(nodes: EditorNode[], uid: string, from: string): void {
  const node = findNode(nodes, uid)
  if (!node || node.name === from || !node.name.trim()) return
  const to = node.name
  node.name = from
  const hits = gateConditions(nodes).filter(
    ({ hit }) => hit && (hit.bare ? hit.target.uid === uid : isSelfOrDescendant(nodes, uid, hit.target.uid)),
  )
  const targets = hits.map(({ hit }) => hit!)
  node.name = to
  hits.forEach(({ cond }, i) => {
    cond.field = targets[i].bare ? to : (nodePathNames(nodes, targets[i].target.uid) ?? [to]).join('/')
  })
}

/** True if `uid` is `ancestorUid` or lives underneath it (guards illegal moves). */
export function isSelfOrDescendant(nodes: EditorNode[], ancestorUid: string, uid: string): boolean {
  const ancestor = findNode(nodes, ancestorUid)
  if (!ancestor) return false
  if (ancestor.uid === uid) return true
  return findNode(ancestor.children, uid) !== null
}

/** Insert `node` relative to `targetUid`. Returns false if the target is gone. */
function insertRelative(
  nodes: EditorNode[],
  targetUid: string,
  node: EditorNode,
  position: DropPosition,
): boolean {
  for (let i = 0; i < nodes.length; i++) {
    if (nodes[i].uid === targetUid) {
      if (position === 'inside') nodes[i].children.push(node)
      else nodes.splice(position === 'before' ? i : i + 1, 0, node)
      return true
    }
    if (insertRelative(nodes[i].children, targetUid, node, position)) return true
  }
  return false
}

/** Move a node in the tree. Rejects dropping a node into itself or its own
 *  subtree (that would detach the subtree from the root). Exported for tests. */
export function moveNodeIn(
  nodes: EditorNode[],
  dragUid: string,
  targetUid: string,
  position: DropPosition,
): boolean {
  if (dragUid === targetUid) return false
  if (isSelfOrDescendant(nodes, dragUid, targetUid)) return false
  const node = findAndRemove(nodes, dragUid)
  if (!node) return false
  if (!insertRelative(nodes, targetUid, node, position)) {
    // Target vanished (shouldn't happen) — put it back at the top level.
    nodes.push(node)
    return false
  }
  return true
}

/** A node whose name path changed since the schema was last saved. */
interface PendingSchemaMove {
  uid: string
  /** The name path its answers are stored under now. */
  from: string[]
  to: string[]
  /** Whether the answers can follow: not through a repeated group, where it
   *  is unclear which entry an answer would land in. */
  carried: boolean
  /** The reviewer chose to leave the answers hidden instead. */
  kept: boolean
}

// [impl->req~edt-41~1]
function pathsByUid(
  nodes: EditorNode[],
  prefix: EditorNode[] = [],
  out = new Map<string, EditorNode[]>(),
): Map<string, EditorNode[]> {
  for (const n of nodes) {
    const chain = [...prefix, n]
    out.set(n.uid, chain)
    pathsByUid(n.children, chain, out)
  }
  return out
}

const startsWith = (path: string[], prefix: string[]) =>
  prefix.length <= path.length && prefix.every((p, i) => path[i] === p)

/**
 * The renames and moves between the schema as last saved and the draft, in
 * the order they apply (parents first, so a child's own move is expressed
 * after its parent's). A node the reviewer chose to leave behind takes its
 * descendants with it, and so does one whose answers cannot follow.
 */
export function pendingSchemaMoves(
  saved: EditorNode[],
  draft: EditorNode[],
  keepHidden: Record<string, true>,
): PendingSchemaMove[] {
  const before = pathsByUid(saved)
  const after = pathsByUid(draft)
  const out: PendingSchemaMove[] = []
  const applied: { from: string[]; to: string[] }[] = []
  const stuck: string[][] = []
  const uids = [...before.keys()].sort((a, b) => before.get(a)!.length - before.get(b)!.length)
  for (const uid of uids) {
    const oldChain = before.get(uid)!
    // [impl->req~dat-380~1]
    const newChain = after.get(uid)
    if (!newChain) continue
    const old = oldChain.map((n) => n.name)
    if (stuck.some((p) => startsWith(old, p))) continue
    const cur = applied.reduce(
      (path, m) => (startsWith(path, m.from) ? [...m.to, ...path.slice(m.from.length)] : path),
      old,
    )
    const to = newChain.map((n) => n.name)
    if (cur.length === to.length && cur.every((n, i) => n === to[i])) continue
    let c = 0
    while (c < cur.length - 1 && c < to.length - 1 && cur[c] === to[c]) c++
    const single = (chain: EditorNode[]) => chain.slice(c, -1).every((n) => n.max === 1)
    const carried = single(oldChain) && single(newChain)
    // [impl->req~dat-350~1]
    const kept = !!keepHidden[uid]
    out.push({ uid, from: cur, to, carried, kept })
    if (carried && !kept) applied.push({ from: cur, to })
    else stuck.push(old)
  }
  return out
}

// ---------------------------------------------------------------------------
// Paper & reference helpers
// ---------------------------------------------------------------------------

/** Identity of a referenced PDF, for duplicate detection: the absolute path
 *  when we have one (desktop), else the stored relative path (browser has none). */
export function pdfKeys(paper: Pick<EditorPaper, 'pdf' | 'sourcePath'>): string[] {
  const keys: string[] = []
  if (paper.sourcePath) keys.push(paper.sourcePath)
  if (paper.pdf) keys.push(paper.pdf)
  return keys
}

/** `base`, or `base-2`, `base-3`, … — the first form not in `taken`. */
export function uniqueId(base: string, taken: ReadonlySet<string>): string {
  let id = base
  let n = 2
  while (taken.has(id)) id = `${base}-${n++}`
  return id
}

export function makePaperFromPdf(
  fileName: string,
  relativePath: string,
  sourcePath: string | undefined,
  existingIds: Set<string>,
): EditorPaper {
  const id = uniqueId(paperIdFromName(fileName), existingIds)
  return {
    uid: nextUid(),
    id,
    title: titleFromName(fileName),
    authors: '',
    doi: '',
    year: '',
    venue: '',
    abstract: '',
    pdf: relativePath,
    sourcePath,
    annotations: {},
  }
}

/** Same split `buildProjectJson` uses, so the duplicate-detection adapter and
 *  the save path never disagree on what an author list is. */
export function splitAuthors(authors: string): string[] {
  return authors
    .split(',')
    .map((a) => a.trim())
    .filter(Boolean)
}

export function paperToDupRecord(p: EditorPaper): DupRecord {
  return {
    title: p.title,
    authors: splitAuthors(p.authors),
    doi: p.doi || undefined,
    // Needed on both sides so the year-gap veto (duplicates.ts) can tell a
    // same-title/different-year pair apart, not just when the incoming ref has one.
    year: parseYear(p.year),
  }
}

export function refToDupRecord(entry: RefEntry): DupRecord {
  return { title: entry.title, authors: entry.authors, doi: entry.doi, year: entry.year }
}

/**
 * The existing paper a parsed reference *certainly* refers to, if any (DOI or
 * exact normalized title). A merely *probable* match is deliberately not
 * returned here: callers fill fields into the result or skip the row
 * outright, neither of which is safe on a guess. Delegates to
 * `classifyImport` so there is one place deciding "the same paper".
 */
export function findMatchingPaper(papers: EditorPaper[], entry: RefEntry): EditorPaper | undefined {
  const verdict = classifyImport(papers.map(paperToDupRecord), [refToDupRecord(entry)])[0]
  if (verdict.kind !== 'certain' || verdict.target.where !== 'existing') return undefined
  return papers[verdict.target.index]
}

/** A new row for a reference with no matching paper. No PDF is attached yet —
 *  `pdfHint`'s file name is a placeholder the user (or a later "Add PDFs…") fills in. */
export function makePaperFromRef(entry: RefEntry, existingIds: Set<string>): EditorPaper {
  const base = entry.title || 'paper'
  const id = uniqueId(paperIdFromName(base), existingIds)
  return {
    uid: nextUid(),
    id,
    title: entry.title,
    authors: entry.authors.join(', '),
    doi: entry.doi ?? '',
    year: entry.year !== undefined ? String(entry.year) : '',
    venue: entry.venue ?? '',
    abstract: entry.abstract ?? '',
    pdf: entry.pdfHint ? pdfHintFileName(entry.pdfHint) : '',
    annotations: {},
  }
}

/** Fill in `match`'s empty fields from `entry`; never overwrites something the
 *  reviewer (or an earlier import) already put there. Returns whether anything changed. */
function fillFromRef(match: EditorPaper, entry: RefEntry): boolean {
  let changed = false
  if (!match.title.trim() && entry.title) {
    match.title = entry.title
    changed = true
  }
  if (!match.authors.trim() && entry.authors.length > 0) {
    match.authors = entry.authors.join(', ')
    changed = true
  }
  if (!match.doi.trim() && entry.doi) {
    match.doi = entry.doi
    changed = true
  }
  if (!match.year.trim() && entry.year !== undefined) {
    match.year = String(entry.year)
    changed = true
  }
  if (!match.venue.trim() && entry.venue) {
    match.venue = entry.venue
    changed = true
  }
  // Unlike every other field here, a heuristic-extracted abstract IS allowed
  // to be overwritten: it's lower-confidence than one a reference manager recorded.
  if ((!match.abstract.trim() || match.abstractFromPdf) && entry.abstract) {
    match.abstract = entry.abstract
    match.abstractFromPdf = undefined
    changed = true
  }
  return changed
}

export function summarizeImport(total: number, updated: number, unchanged: number): string {
  const parts: string[] = []
  if (updated > 0) parts.push(tp('editor.store.updatedExisting', updated))
  if (unchanged > 0) parts.push(t('editor.store.alreadyComplete', { count: unchanged }))
  const detail = parts.length > 0 ? t('editor.store.importDetail', { parts: parts.join(', ') }) : ''
  return tp('editor.store.imported', total, { detail })
}

/** `'merge'` fills `entry` into whatever paper the verdict points at (never
 *  overwriting, via `fillFromRef`); `'separate'` adds it as its own row even
 *  though something looked like a match for it. */
export type DuplicateDecision = 'merge' | 'separate'

/**
 * A batch with at least one `classifyImport`-flagged *probable* duplicate,
 * waiting on the reviewer's per-pair decision before anything is written
 * (same "nothing committed until a choice is made" shape as
 * `ScreeningImportDraft`). Only a `'probable'` verdict is ever read from `decisions`.
 */
export interface DuplicateReviewDraft {
  sourceName: string
  entries: RefEntry[]
  /** Index-aligned with `entries`, straight from `classifyImport`. */
  verdicts: DupVerdict[]
  /** `existingUids[j]` is the uid `classifyImport`'s `{ where: 'existing', index: j }`
   *  refers to — a snapshot, since a verdict's index only makes sense against
   *  the papers array as it stood at classification time. */
  existingUids: string[]
  /** Keyed by entry index; absent means "not decided yet". */
  decisions: Record<number, DuplicateDecision>
}

/**
 * Commit a parsed batch into `s.papers`, in index order, per verdict and (for
 * `'probable'`) the reviewer's decision.
 *
 * Must run in index order: a `{ where: 'batch', index }` target always points
 * at an earlier entry, so `resolvedUid[target.index]` is already set by the
 * time entry `i` runs — resolving chained matches without needing a union-find.
 */
export function commitImport(
  s: { papers: EditorPaper[]; justAdded: Record<string, true> },
  entries: RefEntry[],
  verdicts: DupVerdict[],
  decisions: Record<number, DuplicateDecision>,
  existingUids: string[],
): { updated: number; unchanged: number; added: number } {
  const ids = new Set(s.papers.map((p) => p.id))
  const resolvedUid: string[] = []
  let updated = 0
  let unchanged = 0
  // [impl->req~edt-10~1]
  let added = 0

  entries.forEach((entry, i) => {
    const verdict = verdicts[i]
    const shouldMerge = verdict.kind === 'certain' || (verdict.kind === 'probable' && decisions[i] === 'merge')

    if (shouldMerge && (verdict.kind === 'certain' || verdict.kind === 'probable')) {
      const targetUid =
        verdict.target.where === 'existing' ? existingUids[verdict.target.index] : resolvedUid[verdict.target.index]
      // [impl->req~edt-42~1]
      const match = targetUid ? s.papers.find((p) => p.uid === targetUid) : undefined
      if (match) {
        if (fillFromRef(match, entry)) updated++
        else unchanged++
        resolvedUid[i] = match.uid
        return
      }
      // The target vanished (shouldn't happen — nothing removes a paper mid-import)
      // — fall through and add it as its own row rather than silently dropping it.
    }

    const paper = makePaperFromRef(entry, ids)
    ids.add(paper.id)
    s.papers.push(paper)
    s.justAdded[paper.uid] = true
    resolvedUid[i] = paper.uid
    added++
  })

  return { updated, unchanged, added }
}

// ---------------------------------------------------------------------------
// Building, validating, and opening project JSON
// ---------------------------------------------------------------------------

/** Does any paper hold a recorded answer, consolidated or from a reviewer? */
export function anyPaperAnnotated(papers: EditorPaper[]): boolean {
  const holds = (tree: unknown) =>
    !!tree &&
    typeof tree === 'object' &&
    Object.values(tree).some((list) => Array.isArray(list) && list.some(instanceHoldsAnswer))
  return papers.some((p) => {
    const reviews = (p.extra as { reviews?: unknown } | undefined)?.reviews
    return holds(p.annotations) || (!!reviews && typeof reviews === 'object' && Object.values(reviews).some(holds))
  })
}

/** The schema as a save would write it, to tell whether it changed. */
export function savedSchemaJsonOf(state: { screening?: ScreeningConfig | null; nodes: EditorNode[] }): string {
  return JSON.stringify(state.screening ? screeningSchemaDefs(state.screening) : toAnnotationDefs(state.nodes))
}

/** Assemble the raw JSON object the editor writes. */
export function buildProjectJson(state: {
  version: number
  title?: string
  aiEnabled: boolean
  /** Optional so callers predating this option keep compiling; absent means
   *  enabled, matching `Project.finishCheckbox`'s default. */
  finishCheckbox?: boolean
  reviewers: number
  /** Optional so callers predating this option keep compiling; absent means
   *  no AI seat, matching `Project.aiSeat`'s default. */
  aiSeat?: boolean
  /** Optional for the same reason; absent means `off`. */
  metadataEdit?: MetadataEditMode
  pdfFolder?: string
  crossrefLookup?: boolean
  /** Optional so existing test fixtures (and any other caller predating this
   *  feature) keep compiling unchanged — absent means "not a screening draft". */
  screening?: ScreeningConfig | null
  /** Optional for the same reason `screening?` is above. Absent/null means
   *  "not imported from another project" — the overwhelmingly common case. */
  provenance?: ProjectProvenance | null
  /** Optional for the same reason. Absent/null means no authored protocol. */
  protocol?: ProjectProtocol | null
  /** Optional for the same reason. Absent/null means no schema comment. */
  schemaInfo?: string | null
  /** Optional for the same reason; see `model/schemaVersion.ts`. */
  schemaVersion?: string | null
  schemaHistory?: SchemaHistoryEntry[]
  /** Optional for the same reason; empty/absent means the default folder. */
  annotationsDir?: string
  /** Optional for the same reason. Assignments are keyed by paper `uid`. */
  strict?: StrictConfig | null
  promptOverrides?: PromptOverrides
  extra: Record<string, unknown>
  nodes: EditorNode[]
  papers: EditorPaper[]
}): Record<string, unknown> {
  const promptOverrides = cleanPromptOverrides(state.promptOverrides)
  const title = state.title?.trim()
  const screening = state.screening ?? null
  return {
    ...state.extra,
    version: state.version,
    // Omitted when blank, so the app falls back to the file name.
    ...(title ? { title } : {}),
    ...(state.provenance ? { provenance: state.provenance } : {}),
    ...(state.protocol ? { protocol: state.protocol } : {}),
    ...(state.schemaInfo ? { schemaInfo: state.schemaInfo } : {}),
    ...(state.annotationsDir?.trim() ? { annotationsDir: state.annotationsDir.trim() } : {}),
    ...(state.schemaVersion ? { schemaVersion: state.schemaVersion } : {}),
    ...(state.schemaHistory && state.schemaHistory.length > 0 ? { schemaHistory: state.schemaHistory } : {}),
    // `ai` is only written when disabled, and `reviewers` only when it says
    // more than the single-reviewer default — matching serializeProject.
    config: {
      // A screening draft's schema is the derived projection of its reasons,
      // never the (empty) authored node list — see `Project.screening`.
      schema: screening ? screeningSchemaDefs(screening) : toAnnotationDefs(state.nodes),
      ...(state.aiEnabled ? { ai: true } : {}),
      ...(state.finishCheckbox === false ? { finishCheckbox: false } : {}),
      ...(state.reviewers > 1 ? { reviewers: state.reviewers } : {}),
      ...(state.aiSeat ? { aiSeat: true } : {}),
      ...(screening ? { screening: { reasons: screening.reasons } } : {}),
      ...strictConfigJson(strictForFile(state.strict ?? null, state.papers)),
      ...(state.metadataEdit && state.metadataEdit !== 'off' ? { metadataEdit: state.metadataEdit } : {}),
      ...(state.pdfFolder?.trim() ? { pdfFolder: state.pdfFolder.trim() } : {}),
      ...(state.crossrefLookup ? { crossrefLookup: true } : {}),
      // [impl->req~llm-790~1]
      ...(promptOverrides ? { promptOverrides } : {}),
    },
    papers: state.papers.map((p) => {
      const out: Record<string, unknown> = { ...(p.extra ?? {}) }
      out.id = p.id.trim()
      out.title = p.title.trim()
      out.authors = splitAuthors(p.authors)
      // A second serializer (doesn't go through `serializeProject`), so the
      // string→number boundary for `year` lives here, mirroring `editorStateFromOpened`.
      const y = parseYear(p.year)
      if (y !== undefined) out.year = y
      if (p.venue.trim()) out.venue = p.venue.trim()
      if (p.doi.trim()) out.doi = p.doi.trim()
      if (p.abstract && p.abstract.trim()) out.abstract = p.abstract.trim()
      if (p.abstractFromPdf && p.abstract && p.abstract.trim()) out.abstractFromPdf = true
      out.pdf = p.pdf.trim()
      out.annotations = p.annotations ?? {}
      return out
    }),
  }
}

function strictForFile(strict: StrictConfig | null, papers: EditorPaper[]): StrictConfig | undefined {
  if (!strict) return undefined
  return {
    enabled: strict.enabled,
    persons: strict.persons.map((p) => ({ id: p.id, name: p.name.trim() })),
    assignments: Object.fromEntries(
      papers.filter((p) => strict.assignments[p.uid]).map((p) => [p.id.trim(), strict.assignments[p.uid]]),
    ),
    personsPerPaper: strict.personsPerPaper,
  }
}

/** Whether the paper's file records the seat as finished. */
export function editorSeatFinished(paper: EditorPaper | undefined, seat: number): boolean {
  const finished = paper?.extra?.reviewsFinished as Record<string, unknown> | undefined
  return finished?.[String(seat)] === true
}

// [impl->req~edt-120~1]
// [impl->req~edt-320~1]
/**
 * Validate a draft the same way loading does (structure + schema resolution),
 * plus editor-specific checks. Returns [] when the draft is valid.
 */
export function validateDraft(state: {
  version: number
  title?: string
  aiEnabled: boolean
  finishCheckbox?: boolean
  reviewers: number
  /** Optional for the same reason `buildProjectJson`'s is — see there. */
  screening?: ScreeningConfig | null
  strict?: StrictConfig | null
  extra: Record<string, unknown>
  nodes: EditorNode[]
  papers: EditorPaper[]
}): string[] {
  const errors: string[] = []
  const screening = state.screening ?? null

  if (!screening) {
    // A screening draft has no authored nodes at all — the schema-building
    // section doesn't even render — so these checks are meaningless there.
    if (state.nodes.length === 0) {
      errors.push(t('editor.store.schemaNeedsField'))
    }
    const unnamed = countUnnamed(state.nodes)
    if (unnamed > 0) errors.push(t('editor.store.unnamedFields', { count: unnamed }))
  } else if (screening.reasons.filter((r) => r.trim()).length === 0) {
    errors.push(t('editor.store.screeningNeedsReason'))
  }

  state.papers.forEach((p, i) => {
    const id = p.id.trim()
    if (!id) {
      errors.push(t('editor.store.paperMissingId', { n: i + 1 }))
    } else {
      // The id becomes a directory name verbatim (`splitProjectFiles` in
      // `src/model/project.ts`) — reject anything that would break, or
      // silently mismatch, on some teammate's checkout.
      const problem = paperIdProblem(id)
      if (problem) errors.push(t('editor.store.paperIdProblem', { n: i + 1, id, detail: problem.detail }))
    }
    if (!p.title.trim()) errors.push(t('editor.store.paperMissingTitle', { n: i + 1 }))
    // Screening runs on title + abstract from a reference-manager export with
    // no PDFs at all, so a PDF is only required outside of screening.
    if (!p.pdf.trim() && !screening) errors.push(t('editor.store.paperNoPdf', { n: i + 1 }))
  })
  const ids = state.papers.map((p) => p.id.trim()).filter(Boolean)
  // Not just an exact string match: a case-only or Unicode-normalisation-only
  // difference collapses to the same directory on a case-insensitive
  // checkout, or across macOS's NFD-normalising filesystem — see `paperIdsCollide`.
  const collidingIds = new Set<string>()
  ids.forEach((id, i) => {
    if (ids.some((other, j) => j !== i && paperIdsCollide(id, other))) collidingIds.add(id)
  })
  if (collidingIds.size > 0) errors.push(t('editor.store.duplicateIds', { ids: [...collidingIds].join(', ') }))

  // Only run the structural validators once the basics hold, so their messages
  // don't pile on top of the friendlier ones above.
  if (errors.length > 0) return errors

  const json = buildProjectJson(state)
  try {
    const raw = projectSchema.parse(json)
    // `buildProjectJson` always writes a non-empty `config.schema`; the zod
    // type is only optional to accommodate other schema-validation failures.
    resolveSchema(raw.config.schema ?? [])
    errors.push(...parseStrictConfig(json.config, new Set(ids)).problems)
    // [impl->req~llm-791~1]
    errors.push(...parsePromptOverrides((json.config as { promptOverrides?: unknown }).promptOverrides).problems)
  } catch (err) {
    if (err instanceof z.ZodError) {
      errors.push(...err.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`))
    } else if (err instanceof SchemaError) {
      errors.push(err.message)
    } else {
      errors.push(String(err))
    }
  }
  return errors
}

function countUnnamed(nodes: EditorNode[]): number {
  return nodes.reduce(
    (acc, n) => acc + (n.name.trim() ? 0 : 1) + countUnnamed(n.children),
    0,
  )
}

// ---------------------------------------------------------------------------
// Importing from a screening project
// ---------------------------------------------------------------------------

/** One paper carried over from a screening project. Narrower than `EditorPaper`:
 *  `reviews`/`equal`/`aiUsage` are the screening phase's own record, meaningless
 *  against a different (annotation) schema. */
export interface ScreeningImportRow {
  id: string
  title: string
  authors: string[]
  doi?: string
  year?: number
  venue?: string
  abstract?: string
  /** Carried from `Paper.abstractFromPdf` — the caution stays attached to the
   *  abstract, not to which project file it currently lives in. */
  abstractFromPdf?: boolean
  pdf: string
}

/**
 * What `startFromScreening`/`importFromScreening` found, before the reviewer
 * answers "what about the papers nobody screened yet" — `resolveScreeningImport`
 * is what actually commits rows.
 */
export interface ScreeningImportDraft {
  /** `start`: a fresh editor session next to the screening JSON. `import`:
   *  add rows into the editor session already open. */
  target: 'start' | 'import'
  /** Which kind of project `target: 'start'` creates. Meaningless for
   *  `target: 'import'` — that session's kind is already fixed. */
  startKind: 'annotation' | 'screening'
  sourceHandle: SaveHandle
  sourceName: string
  /** The source project's own `title`, when it set one — not its file name. */
  sourceTitle?: string
  /** The source's own reasons. Seeds a `startKind: 'screening'` target's own
   *  (separately editable) reason list — see `resolveScreeningImport`. */
  screening: ScreeningConfig
  /** Not excluded — `Decision === 'Include'`. Always carried. */
  included: ScreeningImportRow[]
  /** No decision recorded (or an unrecognised one) — carried unless the
   *  reviewer explicitly leaves them out. */
  undecided: ScreeningImportRow[]
  excludedCount: number
  /** Reason → how many excluded papers cited it, for the summary. */
  excludedByReason: Record<string, number>
  /** Undecided papers every reviewer decided identically, not yet adopted by
   *  Consolidation (see `pendingUnanimousDecisions`) — surfaced but not
   *  auto-carried, since adopting them would change the inclusion counts.
   *  Only nonzero when `reviewers > 1`. */
  pendingUnanimousCount: number
  /** The source's seat count. Not a `multiReviewer` boolean: a `startKind:
   *  'screening'` target inherits it outright (see `resolveScreeningImport`). */
  reviewers: number
  /** Every id in the source project, carried or not: a `target: 'start'`
   *  project shares the source's directory (and `annotations/` folder), so a
   *  reused id would collide with a file the source still owns — see
   *  `resolveScreeningImport`. */
  sourceIds: string[]
}

/** `annotations` is the consolidated tree that ships, single- or
 *  multi-reviewer (see `openwiki/architecture.md`); `reviews` would be one
 *  reviewer's opinion, not the project's actual result. */
export function partitionScreeningPapers(project: Project): {
  included: ScreeningImportRow[]
  undecided: ScreeningImportRow[]
  excludedCount: number
  excludedByReason: Record<string, number>
} {
  const included: ScreeningImportRow[] = []
  const undecided: ScreeningImportRow[] = []
  let excludedCount = 0
  // Null-prototype: a plain object let a reason of "constructor" tally onto a
  // function and "__proto__" hit the prototype setter, dropping the row.
  const excludedByReason: Record<string, number> = Object.create(null)

  for (const p of project.papers) {
    const status = screeningStatus(p.annotations)
    const row: ScreeningImportRow = {
      id: p.id,
      title: p.title,
      authors: p.authors,
      doi: p.doi,
      year: p.year,
      venue: p.venue,
      abstract: p.abstract,
      abstractFromPdf: p.abstractFromPdf,
      pdf: p.pdf,
    }
    if (status === 'included') included.push(row)
    else if (status === 'undecided') undecided.push(row)
    else {
      excludedCount++
      const reason = screeningReason(p.annotations)
      if (reason) excludedByReason[reason] = (excludedByReason[reason] ?? 0) + 1
    }
  }
  return { included, undecided, excludedCount, excludedByReason }
}

/** The editor fields an opened project populates, before it is committed to state. */
export interface OpenedEditorState {
  location: ProjectLocation
  version: number
  title: string
  aiEnabled: boolean
  finishCheckbox: boolean
  reviewers: number
  aiSeat: boolean
  metadataEdit: MetadataEditMode
  pdfFolder: string
  crossrefLookup: boolean
  screening: ScreeningConfig | null
  extra: Record<string, unknown>
  provenance: ProjectProvenance | null
  protocol: ProjectProtocol | null
  schemaInfo: string | null
  schemaVersion: string | null
  schemaHistory: SchemaHistoryEntry[]
  annotationsDir: string
  strict: StrictConfig | null
  promptOverrides: PromptOverrides
  nodes: EditorNode[]
  papers: EditorPaper[]
}

/** Trim, drop blanks, and dedupe (first-seen order) — the same rule
 *  `project.ts`'s `parseScreening` applies on load. */
function dedupeTrim(values: string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of values) {
    const v = raw.trim()
    if (!v || seen.has(v)) continue
    seen.add(v)
    out.push(v)
  }
  return out.length > 0 ? out : [...DEFAULT_SCREENING_REASONS]
}

/**
 * Parse an opened project into the editor's draft shape. Throws on invalid
 * JSON or a rejected structure so callers can show a friendly error. Shared
 * by "Edit annotation JSON…" and the per-recent pen.
 */
export function editorStateFromOpened(opened: OpenedProject): OpenedEditorState {
  const data = JSON.parse(opened.text) as Record<string, unknown>
  const parsed = projectSchema.parse(data)
  // Trimmed/deduped like `project.ts`'s loader — a broken reasons list should
  // open into the reasons editor so it can be fixed, not fail to load.
  const screening: ScreeningConfig | null = parsed.config.screening
    ? { reasons: dedupeTrim(parsed.config.screening.reasons) }
    : null
  const papers: EditorPaper[] = parsed.papers.map((p) => {
    const known = new Set([
      'id',
      'title',
      'authors',
      'doi',
      'year',
      'venue',
      'abstract',
      'abstractFromPdf',
      'pdf',
      'annotations',
    ])
    const extra: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(p)) if (!known.has(k)) extra[k] = v
    // Same lenient `year` repair as `project.ts`'s loader, so a hand-edited
    // `"2021"` string opens here rather than landing in `extra`.
    const year = parseYear(p.year)
    return {
      uid: nextUid(),
      id: p.id,
      title: p.title,
      authors: (p.authors ?? []).join(', '),
      doi: p.doi ?? '',
      year: year !== undefined ? String(year) : '',
      venue: p.venue ?? '',
      abstract: p.abstract ?? '',
      abstractFromPdf: p.abstract && p.abstractFromPdf === true ? true : undefined,
      pdf: p.pdf,
      // No absolute source: the file already stores a relative path, and we only
      // re-derive paths for PDFs the user adds in this session.
      sourcePath: undefined,
      annotations: p.annotations ?? {},
      extra,
    }
  })
  // Shared `KNOWN_ROOT_KEYS`, not a second hand-maintained list, so a key
  // parsed explicitly below (like `provenance`) can't also ride along in
  // `extra` and look "changed" on every diff.
  const rootExtra: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(data)) {
    if (!KNOWN_ROOT_KEYS.has(k)) rootExtra[k] = v
  }
  const parsedStrict = parseStrictConfig(data.config, new Set(papers.map((p) => p.id)))
  if (parsedStrict.problems.length > 0) {
    throw new Error(t('editor.store.strictInvalid', { problems: parsedStrict.problems.join(' ') }))
  }
  // [impl->req~llm-791~1]
  const parsedOverrides = parsePromptOverrides((data.config as { promptOverrides?: unknown } | undefined)?.promptOverrides)
  if (parsedOverrides.problems.length > 0) {
    throw new Error(t('editor.store.promptOverridesInvalid', { problems: parsedOverrides.problems.join(' ') }))
  }
  const uidOf = new Map(papers.map((p) => [p.id, p.uid]))
  const strict: StrictConfig | null = parsedStrict.strict
    ? {
        ...parsedStrict.strict,
        assignments: Object.fromEntries(
          Object.entries(parsedStrict.strict.assignments).map(([id, list]) => [uidOf.get(id)!, list]),
        ),
      }
    : null
  return {
    location: { handle: opened.handle, name: opened.name, path: opened.handle.path },
    version: parsed.version ?? 1,
    title: parsed.title ?? '',
    // Absent means disabled; only an explicit `true` allows AI.
    aiEnabled: parsed.config.ai === true,
    // Same rule, same reason — see `Project.finishCheckbox`.
    finishCheckbox: (parsed.config as { finishCheckbox?: unknown }).finishCheckbox !== false,
    // Absent or 1 means single-reviewer, same default as project.ts's loader.
    reviewers: parsed.config.reviewers ?? 1,
    // Absent means no AI seat, same rule as `aiEnabled` above.
    aiSeat: (parsed.config as { aiSeat?: unknown }).aiSeat === true,
    metadataEdit: parseMetadataEditMode((data.config as { metadataEdit?: unknown } | undefined)?.metadataEdit),
    pdfFolder: parsePdfFolder((data.config as { pdfFolder?: unknown } | undefined)?.pdfFolder) ?? '',
    crossrefLookup: (data.config as { crossrefLookup?: unknown } | undefined)?.crossrefLookup === true,
    screening,
    extra: rootExtra,
    provenance: parseProvenance(data.provenance),
    protocol: parseProtocol(data.protocol),
    schemaInfo: parseSchemaInfo(data.schemaInfo),
    schemaVersion: parseSchemaVersion(data.schemaVersion),
    schemaHistory: parseSchemaHistory(data.schemaHistory),
    annotationsDir: typeof data.annotationsDir === 'string' ? data.annotationsDir : '',
    strict,
    promptOverrides: parsedOverrides.overrides ?? {},
    // A screening project's schema is derived, not authored, so there is
    // nothing for the schema-builder tree to hold — see `ProjectEditor.tsx`.
    nodes: screening ? [] : fromAnnotationDefs(parsed.config.schema ?? []),
    papers,
  }
}

/** Map a load failure to the editor's error shape. */
export function openError(err: unknown): EditorError {
  const details =
    err instanceof z.ZodError
      ? err.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
      : [String(err)]
  return { message: t('editor.store.openFailed'), details }
}
