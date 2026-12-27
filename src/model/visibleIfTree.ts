import type { DropPosition, EditorNode } from '../state/editorStore'
import {
  isConditionGroup,
  type VisibleCondition,
  type VisibleIfEntry,
  type VisibleIfSpec,
} from './schema'
import { t, tp } from '../i18n'

/** One condition's gate text, e.g. `"Relevant" = Yes` or `"Study type" has
 *  any answer`. No schema lookup needed: `equals` already carries the real
 *  booleans or option strings. */
function describeCondition(cond: VisibleCondition): string {
  const values = cond.equals ?? []
  if (values.length === 0) return t('editor.visibleIf.hasAnyAnswerOf', { field: cond.field })
  const shown = values.map((v) => (v === true ? t('editor.visibleIf.yes') : v === false ? t('editor.visibleIf.no') : v))
  return t('editor.visibleIf.equals', { field: cond.field, values: shown.join(t('editor.visibleIf.orJoin')) })
}

/** One entry spelled out; a nested group is parenthesised so its AND/OR
 *  precedence is unambiguous. `top` skips the brackets for the root group. */
function describeEntry(entry: VisibleIfEntry, top = false): string {
  if (!isConditionGroup(entry)) return describeCondition(entry)
  if (entry.conditions.length === 0) return t('editor.visibleIf.noConditions')
  const inner = entry.conditions
    .map((e) => describeEntry(e))
    .join(entry.mode === 'all' ? t('editor.visibleIf.andJoin') : t('editor.visibleIf.orJoin'))
  return top ? inner : `(${inner})`
}

/** The one-line label for a node's gate, shown on the schema row's link
 *  button. Deliberately short — more than one entry is only counted, the
 *  full text lives in {@link describeVisibleIfFull}'s tooltip. */
export function describeVisibleIf(spec: VisibleIfSpec | null): string {
  if (!spec || spec.conditions.length === 0) return t('editor.visibleIf.always')
  if (spec.conditions.length === 1) {
    const only = spec.conditions[0]
    // A lone group adds no meaning of its own — describe what is inside it.
    return isConditionGroup(only)
      ? describeVisibleIf(only)
      : t('editor.visibleIf.ifCondition', { condition: describeCondition(only) })
  }
  return t('editor.visibleIf.ifMany', {
    mode: spec.mode === 'all' ? t('editor.visibleIf.modeAll') : t('editor.visibleIf.modeAny'),
    count: spec.conditions.length,
  })
}

/** The same gate spelled out in full, for the button's `title`. */
export function describeVisibleIfFull(spec: VisibleIfSpec | null): string {
  if (!spec || spec.conditions.length === 0) {
    return t('editor.visibleIf.alwaysFull')
  }
  return t('editor.visibleIf.onlyIf', { condition: describeEntry(spec, true) })
}

/** The values a condition on this field may match, if any. Free text/number/
 *  year have no closed set, so only "has any answer" is offered (see
 *  `resolveEquals` in schema.ts, which drops `equals` on those anyway). */
export function optionsOf(field: EditorNode | undefined): string[] {
  if (!field || field.kind !== 'string') return []
  return field.options.filter((o) => o.trim() !== '')
}

/** What kind of answer a watchable field holds, in the reviewer's words. */
export function kindLabel(field: EditorNode | undefined): string {
  if (!field) return t('editor.visibleIf.kind.unknown')
  switch (field.kind) {
    case 'boolean':
      return t('editor.visibleIf.kind.yesNo')
    case 'number':
      return t('editor.visibleIf.kind.number')
    case 'year':
      return t('editor.visibleIf.kind.year')
    case 'group':
      return t('editor.visibleIf.kind.group')
    default: {
      const count = optionsOf(field).length
      return count > 0 ? tp('editor.visibleIf.textChoices', count) : t('editor.visibleIf.kind.freeText')
    }
  }
}

/** The kind of a field as a lowercase phrase inside a sentence. */
export function kindPhrase(field: EditorNode | undefined): string {
  if (!field) return t('editor.visibleIf.phrase.unknown')
  switch (field.kind) {
    case 'boolean':
      return t('editor.visibleIf.phrase.yesNo')
    case 'number':
      return t('editor.visibleIf.phrase.number')
    case 'year':
      return t('editor.visibleIf.phrase.year')
    case 'group':
      return t('editor.visibleIf.phrase.group')
    default:
      return t('editor.visibleIf.phrase.freeText')
  }
}

/** Where a watchable field lives, relative to the node being gated. */
export function whereLabel(levelsUp: number, container: string | null): string {
  if (levelsUp === 0) return t('editor.visibleIf.sameLevel')
  const base = tp('editor.visibleIf.levelsUp', levelsUp)
  return container ? t('editor.visibleIf.inContainer', { base, container }) : base
}

/** Which of the three ranks a target belongs to — the picker's list order,
 *  and what decides whether `value` is a bare name or a path. */
export type GateTargetGroup = 'same' | 'ancestor' | 'elsewhere'

/** A legal gate target plus the level information shown next to it. */
export interface GateTarget {
  node: EditorNode
  /** What goes into `cond.field`. Same-level/ancestor fields keep their bare
   *  name (the per-instance-correct reference inside a repeatable group);
   *  anything else stores its slash-joined absolute path, like `ResolvedDef.id`. */
  value: string
  group: GateTargetGroup
  levelsUp: number
  /** The group the target itself sits in, if any — for "…, in "Findings"". */
  container: string | null
  /** The target's absolute path from the schema root, root name first. */
  path: string[]
}

/** Every typed field in the tree, in document order, with its absolute path.
 *  `selfUid` and its subtree are skipped: a node can't be gated on itself. */
function walkFields(
  nodes: EditorNode[],
  prefix: string[],
  selfUid: string,
  out: GateTarget[],
): void {
  for (const node of nodes) {
    if (node.uid === selfUid) continue
    const path = [...prefix, node.name]
    // A group holds no answer of its own, so it is never a target.
    if (node.kind !== 'group') {
      out.push({ node, value: path.join('/'), group: 'elsewhere', levelsUp: 0, container: null, path })
    }
    walkFields(node.children, path, selfUid, out)
  }
}

/** The pickable fields: same level first, then ancestors nearest-first, then
 *  everything else in document order. `nodePath` (root first, own name last)
 *  turns an ancestor's position into a levels-up distance. `nodes` is the
 *  whole tree for the third rank; `selfUid` excludes the gated node's subtree. */
export function buildTargets(
  siblings: EditorNode[],
  ancestors: EditorNode[],
  nodePath: string[],
  nodes: EditorNode[],
  selfUid: string,
): GateTarget[] {
  const chain = nodePath.slice(0, -1)
  const local: GateTarget[] = [
    ...siblings.map((node) => ({
      node,
      value: node.name,
      group: 'same' as const,
      levelsUp: 0,
      container: null,
      path: [...chain, node.name],
    })),
    ...ancestors.map((node, i) => {
      const idx = chain.lastIndexOf(node.name)
      const common = { node, value: node.name, group: 'ancestor' as const }
      if (idx < 0) return { ...common, levelsUp: i + 1, container: null, path: [node.name] }
      return {
        ...common,
        levelsUp: chain.length - idx,
        container: idx > 0 ? chain[idx - 1] : null,
        path: chain.slice(0, idx + 1),
      }
    }),
  ]

  // Local ranks win and keep the bare-name reference; dedupe so the same
  // field doesn't also appear as a path further down.
  const seen = new Set(local.map((target) => target.node.uid))
  const rest: GateTarget[] = []
  walkFields(nodes, [], selfUid, rest)
  return [...local, ...rest.filter((target) => !seen.has(target.node.uid))]
}

/** One option's text: where the field lives, and what kind of answer it holds.
 *  A cross-branch target shows its whole path to disambiguate same-named fields. */
export function targetLabel(target: GateTarget): string {
  if (target.group === 'elsewhere') {
    return t('editor.visibleIf.elsewhereTarget', { path: target.path.join(' / '), kind: kindLabel(target.node) })
  }
  return t('editor.visibleIf.targetLabel', {
    name: target.node.name,
    where: whereLabel(target.levelsUp, target.container),
    kind: kindLabel(target.node),
  })
}

/** Rewrite the group at `path` (empty = root) through `fn`, leaving every
 *  other object untouched. Backs all four edits below. */
export function mapGroupAt(
  spec: VisibleIfSpec,
  path: number[],
  fn: (group: VisibleIfSpec) => VisibleIfSpec,
): VisibleIfSpec {
  if (path.length === 0) return fn(spec)
  const [i, ...rest] = path
  const child = spec.conditions[i]
  if (!child || !isConditionGroup(child)) return spec
  const conditions = spec.conditions.slice()
  conditions[i] = mapGroupAt(child, rest, fn)
  return { ...spec, conditions }
}

/** The entry at `path`, or undefined if the path leads nowhere. */
export function entryAt(spec: VisibleIfSpec, path: number[]): VisibleIfEntry | undefined {
  let entry: VisibleIfEntry | undefined = spec
  for (const i of path) {
    if (!entry || !isConditionGroup(entry)) return undefined
    entry = entry.conditions[i]
  }
  return entry
}

/** Append an entry to the group at `path`. */
export function addEntryAt(
  spec: VisibleIfSpec,
  path: number[],
  entry: VisibleIfEntry,
): VisibleIfSpec {
  return mapGroupAt(spec, path, (g) => ({
    ...g,
    conditions: [...g.conditions, entry],
  }))
}

/** Replace the entry at `path` (its last index is the entry's own slot). */
export function replaceEntryAt(
  spec: VisibleIfSpec,
  path: number[],
  entry: VisibleIfEntry,
): VisibleIfSpec {
  const i = path[path.length - 1]
  return mapGroupAt(spec, path.slice(0, -1), (g) => ({
    ...g,
    conditions: g.conditions.map((e, j) => (j === i ? entry : e)),
  }))
}

/** Drop the entry at `path`. */
export function removeEntryAt(spec: VisibleIfSpec, path: number[]): VisibleIfSpec {
  const i = path[path.length - 1]
  return mapGroupAt(spec, path.slice(0, -1), (g) => ({
    ...g,
    conditions: g.conditions.filter((_, j) => j !== i),
  }))
}

/** Swap the entry at `path` with its neighbour `delta` slots away. Out-of-range
 *  is a no-op, so callers need no bounds check beyond disabling the button. */
export function moveEntryAt(spec: VisibleIfSpec, path: number[], delta: number): VisibleIfSpec {
  const i = path[path.length - 1]
  return mapGroupAt(spec, path.slice(0, -1), (g) => {
    const j = i + delta
    if (j < 0 || j >= g.conditions.length) return g
    const conditions = g.conditions.slice()
    ;[conditions[i], conditions[j]] = [conditions[j], conditions[i]]
    return { ...g, conditions }
  })
}

export const samePath = (a: number[], b: number[]) =>
  a.length === b.length && a.every((v, i) => v === b[i])

/** Whether relocating `from` to `position` of `to` is legal, judged from the
 *  two paths alone. Shared by the drag-over handler and {@link moveEntryTo}
 *  so the gesture and the edit never disagree. */
export function canMoveEntry(from: number[], to: number[], position: DropPosition): boolean {
  // The root group can't be moved, and nothing sits beside it.
  if (from.length === 0) return false
  if (position !== 'inside' && to.length === 0) return false
  // Dropping a group into itself/its own descendant would detach the subtree.
  const under = to.length >= from.length && from.every((i, k) => to[k] === i)
  if (under && (position === 'inside' || to.length > from.length)) return false
  // Landing beside itself is the identity move, not an edit.
  if (position !== 'inside' && samePath(to, from)) return false
  return true
}

/** Insert `entry` into the group at `path` at `index`; the index is clamped,
 *  so `Infinity` appends. */
function insertEntryAt(
  spec: VisibleIfSpec,
  path: number[],
  entry: VisibleIfEntry,
  index: number,
): VisibleIfSpec {
  return mapGroupAt(spec, path, (g) => {
    const conditions = g.conditions.slice()
    conditions.splice(index, 0, entry)
    return { ...g, conditions }
  })
}

// [impl->req~edt-60~1]
/** Relocate the entry at `from` to `position` of the entry at `to`:
 *  `'before'`/`'after'` make it a sibling, `'inside'` appends it to that group
 *  (`to` empty = root group). No-op for anything {@link canMoveEntry} refuses,
 *  or `'inside'` aimed at a condition rather than a group. */
export function moveEntryTo(
  spec: VisibleIfSpec,
  from: number[],
  to: number[],
  position: DropPosition,
): VisibleIfSpec {
  if (!canMoveEntry(from, to, position)) return spec
  const entry = entryAt(spec, from)
  if (!entry) return spec
  // "Inside" only means anything for a group.
  const into = entryAt(spec, to)
  if (position === 'inside' && !(into && isConditionGroup(into))) return spec

  const depth = from.length - 1
  const fromParent = from.slice(0, depth)
  const fromIndex = from[depth]

  // Removing the entry shifts later indices in its own parent, so the
  // destination path/slot must be read as they'll be *after* removal.
  const dest = position === 'inside' ? to : to.slice(0, -1)
  const shifted =
    dest.length > depth && samePath(dest.slice(0, depth), fromParent) && dest[depth] > fromIndex
      ? [...dest.slice(0, depth), dest[depth] - 1, ...dest.slice(depth + 1)]
      : dest
  let index =
    position === 'inside' ? Infinity : to[to.length - 1] + (position === 'after' ? 1 : 0)
  if (samePath(shifted, fromParent) && index > fromIndex) index -= 1

  return insertEntryAt(removeEntryAt(spec, from), shifted, entry, index)
}

/** Set the AND/OR mode of the group at `path`. */
export function setModeAt(spec: VisibleIfSpec, path: number[], mode: 'all' | 'any'): VisibleIfSpec {
  return mapGroupAt(spec, path, (g) => ({ ...g, mode }))
}

/** True while some condition is set to "specific value" with none chosen. */
export function hasEmptyValueCondition(spec: VisibleIfSpec | null): boolean {
  return (
    spec?.conditions.some((e) => (isConditionGroup(e) ? hasEmptyValueCondition(e) : e.equals?.length === 0)) ?? false
  )
}

/** Drop empty groups, and the whole gate once nothing is left. The store does
 *  this too (`cleanVisibleIf`, on save), but doing it here keeps an abandoned
 *  "+ Add group" click out of the editor state from the start. */
export function pruneEmptyGroups(spec: VisibleIfSpec | null): VisibleIfSpec | null {
  if (!spec) return null
  const conditions: VisibleIfEntry[] = []
  for (const entry of spec.conditions) {
    if (!isConditionGroup(entry)) {
      conditions.push(entry)
      continue
    }
    const nested = pruneEmptyGroups(entry)
    if (nested) conditions.push(nested)
  }
  return conditions.length > 0 ? { ...spec, conditions } : null
}

/** True if any condition watches a field outside this node's own level and
 *  ancestor chain — the case where the repeatable-group rule needs saying. */
export function usesElsewhere(entry: VisibleIfEntry, targets: GateTarget[]): boolean {
  if (isConditionGroup(entry)) return entry.conditions.some((e) => usesElsewhere(e, targets))
  return targets.find((target) => target.value === entry.field)?.group === 'elsewhere'
}
