import { isField, type FieldType, type ResolvedDef } from '../../model/schema'
import { emptyValue, type AnnotationValueTree, type FieldValue } from '../../model/annotations'
import { deepEqualJson, type Project } from '../../model/project'
import { t, tp, type MessageKey } from '../../i18n'
import {
  ancestorsOf,
  moveInDefs,
  moveInMarks,
  moveInTree,
  newSchemaVersionId,
  pendingMoves,
  type SchemaHistoryEntry,
  type SchemaMove,
} from '../../model/schemaVersion'
import { arrOf, valueAt, valueToString } from '../treeHelpers'
import { conflictId, merge3, sOrNull, type FieldConflict, type MergeNote } from './types'

/** A schema row's `canonical`: the node's name path plus which part of it. */
export function schemaCanonical(path: string[], part: string): string {
  return JSON.stringify([path, part])
}

export function parseSchemaCanonical(canonical: string): { path: string[]; part: string } | null {
  try {
    const [path, part] = JSON.parse(canonical) as [string[], string]
    return Array.isArray(path) && typeof part === 'string' ? { path, part } : null
  } catch {
    return null
  }
}

const TYPE_WORDS: Record<string, MessageKey> = {
  string: 'git.merge.typeWord.text',
  number: 'git.merge.typeWord.number',
  boolean: 'git.merge.typeWord.yesNo',
  year: 'git.merge.typeWord.year',
}

function describeType(type: FieldType | undefined): string {
  return type ? t(TYPE_WORDS[type]) : t('git.merge.typeWord.group')
}

// [impl->req~git-255~1]
function describeVisibleIf(v: ResolvedDef['visibleIf']): string {
  if (!v) return t('git.merge.alwaysShown')
  return JSON.stringify(v)
}

/** Node identity is its name within its parent, so a rename reads as a
 *  removal plus an addition — each one-sided, and so merged without asking. */
function withoutIds(d: ResolvedDef | undefined): unknown {
  if (!d) return undefined
  const { id: _id, children, ...rest } = d
  return { ...rest, children: children.map(withoutIds) }
}

/** Ours' order, with each node only theirs has placed after the sibling it
 *  follows there. */
function mergedOrder(ours: ResolvedDef[], theirs: ResolvedDef[]): string[] {
  const order = ours.map((d) => d.name)
  const theirNames = new Set(theirs.map((d) => d.name))
  theirs.forEach((d, i) => {
    if (order.includes(d.name)) return
    let at = 0
    for (let j = i - 1; j >= 0; j--) {
      const k = order.indexOf(theirs[j].name)
      if (k >= 0) {
        at = k + 1
        break
      }
    }
    // After any nodes only ours added there, so each side's additions stay together.
    while (at < order.length && !theirNames.has(order[at])) at++
    order.splice(at, 0, d.name)
  })
  return order
}

/**
 * Merge the schema node by node. The result keeps every node either side
 * still has — a node removed on one side and changed on the other becomes a
 * keep-or-remove row rather than a guess — because the annotation trees are
 * walked against it, and a node missing here would let its answers slip out
 * of the merge. Property rows hold ours until the reviewer decides.
 */
export function mergeSchemaDefs(
  base: ResolvedDef[] | undefined,
  ours: ResolvedDef[],
  theirs: ResolvedDef[],
  path: string[],
  conflicts: FieldConflict[],
): ResolvedDef[] {
  const byName = (defs: ResolvedDef[] | undefined) => new Map((defs ?? []).map((d) => [d.name, d]))
  const b = byName(base)
  const o = byName(ours)
  const tm = byName(theirs)
  const label = (name: string, what: string) => `${[...path, name].join(' › ')} — ${what}`
  const out: ResolvedDef[] = []

  for (const name of mergedOrder(ours, theirs)) {
    const bd = b.get(name)
    const od = o.get(name)
    const td = tm.get(name)
    const push = (conflict: Omit<FieldConflict, 'id' | 'paperId' | 'paperTitle' | 'tree'>) =>
      conflicts.push({
        id: conflictId('', { kind: 'schema' }, conflict.canonical),
        paperId: '',
        paperTitle: '',
        tree: { kind: 'schema' },
        ...conflict,
      })

    if (!od || !td) {
      const present = (od ?? td)!
      if (bd && deepEqualJson(withoutIds(bd), withoutIds(present))) continue // removed on the other side
      if (bd) {
        const word = (has: boolean) => (has ? t('git.merge.keepIt') : t('git.merge.removeIt'))
        push({
          canonical: schemaCanonical([...path, name], 'presence'),
          label: label(name, t('git.merge.schema.presence')),
          type: 'choice',
          base: null,
          ours: 'ours',
          theirs: 'theirs',
          oursText: word(!!od),
          theirsText: word(!!td),
          payload: { ours: od ? 'keep' : 'remove', theirs: td ? 'keep' : 'remove' },
        })
      }
      out.push(present)
      continue
    }

    const node: ResolvedDef = { ...od }
    const nodePath = [...path, name]
    const part = <K extends keyof ResolvedDef>(
      key: K,
      what: string,
      row: (bv: ResolvedDef[K] | undefined, ov: ResolvedDef[K], tv: ResolvedDef[K]) => Omit<
        FieldConflict,
        'id' | 'paperId' | 'paperTitle' | 'tree' | 'canonical' | 'label'
      >,
    ) => {
      const m = merge3<ResolvedDef[K] | undefined>(bd?.[key], od[key], td[key], deepEqualJson)
      if (m) {
        ;(node as unknown as Record<string, unknown>)[key] = m.value
        return
      }
      push({ canonical: schemaCanonical(nodePath, key), label: label(name, what), ...row(bd?.[key], od[key], td[key]) })
    }
    const choice = <T,>(describe: (v: T) => string) => (_b: unknown, ov: T, tv: T) => ({
      type: 'choice' as const,
      base: null,
      ours: 'ours',
      theirs: 'theirs',
      oursText: describe(ov),
      theirsText: describe(tv),
      payload: { ours: ov, theirs: tv },
    })
    part('type', t('git.merge.schema.kind'), choice(describeType))
    part('min', t('git.merge.schema.min'), (bv, ov, tv) => ({ type: 'number', base: bv ?? null, ours: ov, theirs: tv }))
    part('max', t('git.merge.schema.max'), (bv, ov, tv) => ({
      type: 'number',
      base: bv ?? null,
      ours: ov,
      theirs: tv,
    }))
    part('required', t('git.merge.schema.required'), (bv, ov, tv) => ({ type: 'boolean', base: bv ?? false, ours: ov, theirs: tv }))
    part('description', t('git.merge.schema.description'), (bv, ov, tv) => ({
      type: 'string',
      base: sOrNull(bv),
      ours: sOrNull(ov),
      theirs: sOrNull(tv),
    }))
    part('options', t('git.merge.schema.options'), (bv, ov, tv) => ({
      type: 'string',
      base: (bv ?? []).join('\n'),
      ours: (ov ?? []).join('\n'),
      theirs: (tv ?? []).join('\n'),
    }))
    part('visibleIf', t('git.merge.schema.visibleIf'), choice(describeVisibleIf))
    node.children = mergeSchemaDefs(bd?.children, od.children, td.children, nodePath, conflicts)
    out.push(node)
  }
  return out
}

/** Ids are derived from the name path (see `resolveDefs`), so recompute them
 *  once the merge has settled which nodes exist where. */
export function withPathIds(defs: ResolvedDef[], parent = ''): ResolvedDef[] {
  return defs.map((d) => {
    const id = parent ? `${parent}/${d.name}` : d.name
    return { ...d, id, children: withPathIds(d.children, id) }
  })
}

function defsAt(schema: ResolvedDef[], path: string[]): { list: ResolvedDef[]; index: number } | null {
  let list = schema
  for (let i = 0; i < path.length; i++) {
    const index = list.findIndex((d) => d.name === path[i])
    if (index < 0) return null
    if (i === path.length - 1) return { list, index }
    list = list[index].children
  }
  return null
}

export function applySchemaRow(draft: Project, conflict: FieldConflict, value: FieldValue, chosen: unknown): void {
  const parsed = parseSchemaCanonical(conflict.canonical)
  if (!parsed) return
  const at = defsAt(draft.schema, parsed.path)
  if (!at) return
  const def = at.list[at.index]
  switch (parsed.part) {
    case 'rename': {
      // Ours is already in place; theirs moves the field and every answer and
      // link under it, and becomes the move the merge's version records.
      const move = chosen as SchemaMove | null
      if (!move) break
      const moved = withMoves(draft, [move])
      draft.schema = moved.schema
      draft.papers = moved.papers
      const back = { from: move.to, to: move.from }
      draft.schemaHistory = draft.schemaHistory.map((e) =>
        e.id === draft.schemaVersion
          ? { ...e, moves: e.moves.map((m) => (samePath(m.from, back.from) && samePath(m.to, back.to) ? move : m)) }
          : e,
      )
      break
    }
    case 'presence':
      if (chosen === 'remove') at.list.splice(at.index, 1)
      break
    case 'type':
    case 'visibleIf':
      ;(def as unknown as Record<string, unknown>)[parsed.part] = chosen
      break
    case 'min':
      def.min = typeof value === 'number' && value >= 0 ? Math.floor(value) : def.min
      break
    case 'max':
      def.max = typeof value === 'number' && value >= 1 ? Math.floor(value) : null
      break
    case 'required':
      def.required = value === true
      break
    case 'description': {
      const s = valueToString(value).trim()
      def.description = s || undefined
      break
    }
    case 'options': {
      const lines = [...new Set(valueToString(value).split('\n').map((l) => l.trim()).filter(Boolean))]
      def.options = lines.length > 0 ? lines : undefined
      break
    }
  }
}

/**
 * Schema nodes in `baseDefs` but missing from `mergedDefs`, at any depth,
 * paired with the ancestor path needed to find that node's data in an actual
 * paper tree (see `countAtPath`).
 */
function collectRemovedDefs(
  baseDefs: ResolvedDef[],
  mergedDefs: ResolvedDef[],
  path: string[] = [],
): { path: string[]; def: ResolvedDef }[] {
  const mergedByName = new Map(mergedDefs.map((d) => [d.name, d]))
  const out: { path: string[]; def: ResolvedDef }[] = []
  for (const def of baseDefs) {
    const merged = mergedByName.get(def.name)
    if (!merged) {
      out.push({ path, def })
    } else if (def.children.length > 0) {
      out.push(...collectRemovedDefs(def.children, merged.children, [...path, def.name]))
    }
  }
  return out
}

/** Sum of non-empty answers under `def`'s subtree in `tree` — what a removal
 *  here would discard. "Non-empty" uses the same absent-vs-empty rule as
 *  `valueAt`: an untouched boolean or unset string is not an answer. */
function countAnswers(defs: ResolvedDef[], tree: AnnotationValueTree | undefined): number {
  // [impl->req~git-260~1]
  let n = 0
  for (const def of defs) {
    for (const inst of arrOf(tree, def.name)) {
      if (isField(def) && valueAt(def, inst) !== emptyValue(def.type)) n++
      if (def.children.length > 0) n += countAnswers(def.children, inst.children)
    }
  }
  return n
}

/** Descends `tree` through `path` (every instance at every level, since a
 *  removed node under a repeatable ancestor can have answers in more than one
 *  row) and sums `countAnswers` for `def` at the bottom. The side that
 *  dropped this node has no array there, so it contributes 0 — no double-count. */
function countAtPath(path: string[], def: ResolvedDef, tree: AnnotationValueTree | undefined): number {
  if (path.length === 0) return countAnswers([def], tree)
  const [head, ...rest] = path
  let n = 0
  for (const inst of arrOf(tree, head)) n += countAtPath(rest, def, inst.children)
  return n
}

/**
 * Schema nodes the merge removed that still hold answers. Nothing is lost —
 * the trees are merged against every node either side kept, and answers under
 * a node the schema no longer has are carried as hidden answers (see
 * `orphanedNodes`) — but the reviewer should hear that they went out of view.
 */
export function schemaRemovalNote(
  base: Project | null,
  mergedSchema: ResolvedDef[],
  ours: Project,
  theirs: Project,
): MergeNote | null {
  if (!base) return null
  const removed = collectRemovedDefs(base.schema, mergedSchema)
  if (removed.length === 0) return null
  const trees = [
    ...ours.papers.map((p) => p.annotations),
    ...theirs.papers.map((p) => p.annotations),
    ...ours.papers.flatMap((p) => Object.values(p.reviews)),
    ...theirs.papers.flatMap((p) => Object.values(p.reviews)),
  ]
  let total = 0
  const names: string[] = []
  for (const { path, def } of removed) {
    const count = trees.reduce((sum, tree) => sum + countAtPath(path, def, tree), 0)
    if (count > 0) {
      total += count
      names.push(def.name)
    }
  }
  if (total === 0) return null
  return {
    kind: 'schema-removed-answers',
    message: tp('git.merge.schemaRemovedAnswers', total, { names: names.map((n) => `"${n}"`).join(', ') }),
  }
}

/** `project` with the renames and moves of `history` it has not seen applied
 *  to its schema, answers and field links. */
export function atHistory(project: Project, history: SchemaHistoryEntry[]): Project {
  const pending = pendingMoves(history, project.schemaVersion, '')
  return pending === 'unknown' ? project : withMoves(project, pending)
}

/** `project` with `moves` applied to its schema, answers and field links. */
export function withMoves(project: Project, pending: SchemaMove[]): Project {
  if (pending.length === 0) return project
  return {
    ...project,
    schema: pending.reduce(moveInDefs, project.schema),
    papers: project.papers.map((p) => ({
      ...p,
      annotations: pending.reduce(moveInTree, p.annotations)!,
      reviews: Object.fromEntries(Object.entries(p.reviews).map(([k, v]) => [k, pending.reduce(moveInTree, v)!])),
      marks: pending.reduce(moveInMarks, p.marks),
      reviewMarks: Object.fromEntries(Object.entries(p.reviewMarks).map(([k, v]) => [k, pending.reduce(moveInMarks, v)])),
    })),
  }
}

// [impl->req~git-257~1]
/** A field both sides renamed or moved since the base, to different places. */
interface RenameClash {
  base: string[]
  ours: string[]
  theirs: string[]
}

// [impl->req~git-257~1]
const samePath = (a: string[], b: string[]) => a.length === b.length && a.every((n, i) => n === b[i])
const underPath = (path: string[], prefix: string[]) =>
  prefix.length <= path.length && prefix.every((n, i) => path[i] === n)

/** The moves `side` has made since `base`, in history order. */
function movesSince(history: SchemaHistoryEntry[], side: string | null, base: string | null): SchemaMove[] {
  if (!side) return []
  const mine = ancestorsOf(history, side)
  const shared = base ? ancestorsOf(history, base) : new Set<string>()
  return history.filter((e) => mine.has(e.id) && !shared.has(e.id)).flatMap((e) => e.moves)
}

function followMoves(path: string[], moves: SchemaMove[]): string[] {
  return moves.reduce((p, m) => (underPath(p, m.from) ? [...m.to, ...p.slice(m.from.length)] : p), path)
}

/**
 * Nodes of the base schema that both sides moved, to different places. Applying
 * both sides' moves one after the other would let whichever comes first in the
 * history win and leave the other side's answers hidden under a name nobody
 * has any more — this is a decision for the reviewer. Only the topmost node of
 * a clash is reported: its children move with it.
 */
export function renameClashes(
  history: SchemaHistoryEntry[],
  base: Project | null,
  ours: Project,
  theirs: Project,
): RenameClash[] {
  if (!base) return []
  const oursMoves = movesSince(history, ours.schemaVersion, base.schemaVersion)
  const theirsMoves = movesSince(history, theirs.schemaVersion, base.schemaVersion)
  if (oursMoves.length === 0 || theirsMoves.length === 0) return []
  const out: RenameClash[] = []
  const walk = (defs: ResolvedDef[], prefix: string[]) => {
    for (const d of defs) {
      const path = [...prefix, d.name]
      const o = followMoves(path, oursMoves)
      const th = followMoves(path, theirsMoves)
      if (!samePath(o, path) && !samePath(th, path) && !samePath(o, th)) {
        out.push({ base: path, ours: o, theirs: th })
        continue
      }
      walk(d.children, path)
    }
  }
  walk(base.schema, [])
  return out
}

/** The merged schema's version: either side's when it already includes the
 *  other's, otherwise a new one descending from both. */
export function mergedSchemaVersion(
  history: SchemaHistoryEntry[],
  ours: string | null,
  theirs: string | null,
): { id: string | null; history: SchemaHistoryEntry[] } {
  if (ours === theirs || theirs === null) return { id: ours, history }
  if (ours === null) return { id: theirs, history }
  if (ancestorsOf(history, ours).has(theirs)) return { id: ours, history }
  if (ancestorsOf(history, theirs).has(ours)) return { id: theirs, history }
  const id = newSchemaVersionId()
  return { id, history: [...history, { id, parents: [ours, theirs], at: new Date().toISOString(), moves: [] }] }
}
