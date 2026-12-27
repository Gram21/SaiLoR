import { isField, type ResolvedDef } from '../../model/schema'
import { orphanedNodes, type AnnotationValueTree, type FieldValue, type InstanceNode } from '../../model/annotations'
import { deepEqualJson } from '../../model/project'
import { formatPath, displayPath, type RawSeg } from '../../model/paths'
import { t } from '../../i18n'
import { arrOf, valueAt } from '../treeHelpers'
import { conflictId, merge3, type FieldConflict, type MergeNote, type MergeTree } from './types'

/**
 * A JSON-comparable snapshot of one repeatable instance's whole subtree, used
 * only to ask "did this instance change", never written to `merged`. Needed
 * because positional matching (`bArr[i]` vs `oArr[i]`) must look past the top
 * field to see whether anything nested differs.
 */
function snapshotInstance(def: ResolvedDef, inst: InstanceNode | undefined): unknown {
  return {
    value: isField(def) ? valueAt(def, inst) : undefined,
    children: def.children.length > 0 ? snapshotTree(def.children, inst?.children) : undefined,
  }
}

function snapshotTree(defs: ResolvedDef[], tree: AnnotationValueTree | undefined): unknown {
  // [impl->req~git-270~1]
  const out: Record<string, unknown> = {}
  for (const d of defs) out[d.name] = arrOf(tree, d.name).map((inst) => snapshotInstance(d, inst))
  // Answers under names this schema no longer has are carried through the
  // merge (see `mergeTree`), so leaving them out here would let "did this
  // instance change" answer no about a subtree that did.
  return Object.assign(out, orphanedNodes(defs, tree))
}

/**
 * Bug 2: a deletion on one side shifts every later index, so positional
 * matching can strand an edit the other side made on what's now a phantom
 * slot. Not resolvable by guessing which surviving entry the edit "really"
 * belongs to, so it's detected instead: one side's count dropped below
 * base's while the other side changed an instance at or beyond that drop.
 */
function shrunkAndEdited(
  def: ResolvedDef,
  bArr: InstanceNode[],
  oArr: InstanceNode[],
  tArr: InstanceNode[],
): boolean {
  const bLen = bArr.length
  let shrunkLen: number
  let otherArr: InstanceNode[]
  if (oArr.length < bLen && tArr.length >= bLen) {
    shrunkLen = oArr.length
    otherArr = tArr
  } else if (tArr.length < bLen && oArr.length >= bLen) {
    shrunkLen = tArr.length
    otherArr = oArr
  } else {
    return false
  }
  for (let i = shrunkLen; i < bLen; i++) {
    if (!deepEqualJson(snapshotInstance(def, bArr[i]), snapshotInstance(def, otherArr[i]))) return true
  }
  return false
}

/** Builds a `mergeTree` closure bound to one paper/tree's conflict sink, so the
 *  recursion doesn't re-thread `paperId`/`paperTitle` through every level. */
export function makeTreeMerger(
  paperId: string,
  paperTitle: string,
  conflicts: FieldConflict[],
  notes: MergeNote[],
  refusals: string[],
) {
  /**
   * Walks the merged schema. Instance count is the union of all three sides
   * (clamped to `def.max`); arrays are never compacted because position
   * carries meaning (consolidation lines up reviewer entries by index — see
   * `src/consolidate/apply.ts`), so closing a gap would re-point that
   * alignment. A field both sides changed differently becomes a conflict row,
   * and `merged` holds *our* value until resolved — the safe side if
   * resolution is skipped.
   */
  function mergeTree(
    defs: ResolvedDef[],
    treeId: MergeTree,
    base: AnnotationValueTree | undefined,
    ours: AnnotationValueTree | undefined,
    theirs: AnnotationValueTree | undefined,
    prefix: RawSeg[],
  ): AnnotationValueTree {
    const out: AnnotationValueTree = {}
    for (const def of defs) {
      const bArr = arrOf(base, def.name)
      const oArr = arrOf(ours, def.name)
      const tArr = arrOf(theirs, def.name)
      // Bugs 1 and 2 only apply to *repeatable* nodes, where "base doesn't
      // have one there" is a meaningful absence. A `max: 1` field's array is
      // always length 1 once resolved, so an empty `bArr` there just means
      // the paper didn't exist at base — fall through to ordinary merge3.
      const repeatable = def.max === null || def.max > 1

      // Bug 2: refuse rather than strand an edit on a phantom slot.
      if (repeatable && shrunkAndEdited(def, bArr, oArr, tArr)) {
        refusals.push(
          `verbatim:${t('git.merge.verbatimRefusal', { name: def.name, paper: paperTitle })}`,
        )
        out[def.name] = oArr
        continue
      }

      // Bug 1: when both sides grew this node past base's length, the surplus
      // instances are additions, not competing values for the same slot —
      // overlaying them index-by-index would silently drop one side's
      // addition or recombine fields from two different new entries into one
      // nobody wrote. Only the new tail is appended raw; indices base already
      // had still go through the ordinary per-field merge below.
      const bothGrew = repeatable && oArr.length > bArr.length && tArr.length > bArr.length
      const mergeCount = bothGrew
        ? bArr.length
        : Math.max(bArr.length, oArr.length, tArr.length, Math.max(def.min, 1))

      const instances: InstanceNode[] = []
      for (let i = 0; i < mergeCount; i++) {
        const segs: RawSeg[] = [...prefix, { name: def.name, index: i }]
        const inst: InstanceNode = {}

        if (isField(def)) {
          const bv = valueAt(def, bArr[i])
          const ov = valueAt(def, oArr[i])
          const tv = valueAt(def, tArr[i])
          const m = merge3<FieldValue>(bv, ov, tv, (a, b) => a === b)
          if (m) {
            inst.value = m.value
          } else {
            inst.value = ov
            conflicts.push({
              id: conflictId(paperId, treeId, formatPath(segs)),
              paperId,
              paperTitle,
              tree: treeId,
              canonical: formatPath(segs),
              label: displayPath(segs),
              // isField(def) guarantees def.type is set.
              type: def.type!,
              options: def.options,
              base: bv,
              ours: ov,
              theirs: tv,
            })
          }
        }

        if (def.children.length > 0) {
          inst.children = mergeTree(
            def.children,
            treeId,
            bArr[i]?.children,
            oArr[i]?.children,
            tArr[i]?.children,
            segs,
          )
        }

        instances.push(inst)
      }

      if (bothGrew) {
        instances.push(...oArr.slice(bArr.length), ...tArr.slice(bArr.length))
        notes.push({
          kind: 'repeatable-additions-kept',
          message: t('git.merge.repeatableAdded', { name: def.name, paper: paperTitle }),
        })
      }

      out[def.name] = def.max !== null ? instances.slice(0, def.max) : instances
    }
    // Answers under names this schema no longer has (see `orphanedNodes`):
    // carried through rather than dropped, or a merge would be what makes a
    // field removal permanent — exactly what load/save now refuses to do.
    // Ours wins where both sides have one, the same side an unresolved
    // `merge3` conflict keeps. No conflict row: there is no schema left to
    // render one from, and no canonical path to key it by — but losing the
    // other side's copy silently is not acceptable either, so it is said out
    // loud instead.
    const ourOrphans = orphanedNodes(defs, ours)
    const theirOrphans = orphanedNodes(defs, theirs)
    for (const name of Object.keys(ourOrphans)) {
      if (name in theirOrphans && !deepEqualJson(ourOrphans[name], theirOrphans[name])) {
        notes.push({
          kind: 'orphans-kept-ours',
          message: t('git.merge.orphansKeptOurs', { name, paper: paperTitle }),
        })
      }
    }
    Object.assign(out, theirOrphans, ourOrphans)
    return out
  }
  return mergeTree
}
