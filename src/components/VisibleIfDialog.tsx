import { useRef, useState, type DragEvent } from 'react'
import { useEditorStore, type DropPosition, type EditorNode } from '../state/editorStore'
import {
  isConditionGroup,
  type VisibleCondition,
  type VisibleIfEntry,
  type VisibleIfSpec,
} from '../model/schema'
import {
  addEntryAt,
  buildTargets,
  canMoveEntry,
  describeVisibleIf,
  describeVisibleIfFull,
  entryAt,
  hasEmptyValueCondition,
  kindLabel,
  kindPhrase,
  mapGroupAt,
  moveEntryAt,
  moveEntryTo,
  optionsOf,
  pruneEmptyGroups,
  removeEntryAt,
  replaceEntryAt,
  samePath,
  setModeAt,
  targetLabel,
  usesElsewhere,
  whereLabel,
  type GateTarget,
  type GateTargetGroup,
} from '../model/visibleIfTree'
import { t, useT } from '../i18n'
import { Modal } from './Modal'

export {
  describeVisibleIf,
  describeVisibleIfFull,
  kindLabel,
  whereLabel,
  buildTargets,
  targetLabel,
  mapGroupAt,
  addEntryAt,
  replaceEntryAt,
  removeEntryAt,
  moveEntryAt,
  canMoveEntry,
  moveEntryTo,
  setModeAt,
  hasEmptyValueCondition,
  pruneEmptyGroups,
  type GateTargetGroup,
  type GateTarget,
}

interface VisibleIfDialogProps {
  node: EditorNode
  /** The gated node's own path through the schema tree, root first, its own
   *  name last — shown as the dialog's context and used to place ancestors. */
  nodePath: string[]
  /** Fields in the same children array — the legal same-level targets. */
  siblings: EditorNode[]
  /** Fields on the direct ancestor chain, nearest first, also legal targets. */
  ancestors: EditorNode[]
  /** The whole editor tree, for the cross-branch targets. */
  nodes: EditorNode[]
  onClose: () => void
}

/** The edits a nested group's UI needs, threaded down by path. */
interface GateActions {
  setMode: (path: number[], mode: 'all' | 'any') => void
  setEntry: (path: number[], entry: VisibleIfEntry) => void
  remove: (path: number[]) => void
  add: (path: number[], entry: VisibleIfEntry) => void
  move: (path: number[], delta: number) => void
  moveTo: (from: number[], to: number[], position: DropPosition) => void
  keyOf: (entry: VisibleIfEntry) => number
}

/** Where the currently dragged entry would land. */
interface GateDropTarget {
  path: number[]
  position: DropPosition
}

/** The drag state the whole gate shares, so one entry's drag can be read by
 *  every possible drop target. */
interface GateDrag {
  path: number[] | null
  target: GateDropTarget | null
  setPath: (path: number[] | null) => void
  setTarget: (target: GateDropTarget | null) => void
}

/** Drag/drop plumbing for one entry's handle and box, modelled on the schema
 *  tree's rows: the box is only `draggable` once the handle is pressed
 *  (otherwise selects/checkboxes inside it stop working), and an illegal
 *  target is refused by *not* preventing the dragover default, so the cursor
 *  says so on its own. `allowInside` separates a group (droppable into) from
 *  a condition (only besides). */
function useEntryDrag(
  path: number[],
  drag: GateDrag,
  actions: GateActions,
  allowInside: boolean,
) {
  const [armed, setArmed] = useState(false)
  const dragging = drag.path !== null && samePath(drag.path, path)
  const position =
    drag.target && samePath(drag.target.path, path) ? drag.target.position : null

  /** Which third of the box the cursor sits in. The root group is one big
   *  "inside": it has no siblings to land between. */
  const positionFor = (e: DragEvent<HTMLDivElement>): DropPosition => {
    if (!allowInside) {
      const rect = e.currentTarget.getBoundingClientRect()
      return (e.clientY - rect.top) / rect.height < 0.5 ? 'before' : 'after'
    }
    if (path.length === 0) return 'inside'
    const rect = e.currentTarget.getBoundingClientRect()
    const ratio = (e.clientY - rect.top) / rect.height
    return ratio < 0.25 ? 'before' : ratio > 0.75 ? 'after' : 'inside'
  }

  return {
    /** On the `⠿` span: arms the drag, and nothing else. */
    handle: {
      className: 'schema-handle',
      title: t('editor.visibleIf.handleTitle'),
      'aria-hidden': true as const,
      onPointerDown: () => setArmed(true),
      onPointerUp: () => setArmed(false),
    },
    /** On the entry's own box. */
    box: {
      draggable: armed,
      onDragStart: (e: DragEvent<HTMLDivElement>) => {
        // Firefox refuses to start a drag without any payload; the path itself
        // travels in React state, which every drop target already reads.
        e.dataTransfer.setData('text/plain', path.join('.'))
        e.dataTransfer.effectAllowed = 'move'
        e.stopPropagation()
        drag.setPath(path)
      },
      onDragEnd: () => {
        setArmed(false)
        drag.setPath(null)
        drag.setTarget(null)
      },
      onDragOver: (e: DragEvent<HTMLDivElement>) => {
        if (!drag.path) return
        const next = positionFor(e)
        // Not preventing default marks this as an invalid drop target.
        if (!canMoveEntry(drag.path, path, next)) return
        e.preventDefault()
        e.stopPropagation()
        e.dataTransfer.dropEffect = 'move'
        if (position !== next) drag.setTarget({ path, position: next })
      },
      onDragLeave: (e: DragEvent<HTMLDivElement>) => {
        // Also fires when crossing onto the box's own controls; ignore those
        // so the indicator doesn't flicker.
        const next = e.relatedTarget as Node | null
        if (next && e.currentTarget.contains(next)) return
        if (position) drag.setTarget(null)
      },
      onDrop: (e: DragEvent<HTMLDivElement>) => {
        e.preventDefault()
        e.stopPropagation()
        if (drag.path && position) actions.moveTo(drag.path, path, position)
        drag.setPath(null)
        drag.setTarget(null)
      },
    },
    /** The two state classes, sharing the schema tree's names and CSS idioms. */
    dragClass: [dragging ? 'dragging' : '', position ? `drag-over-${position}` : '']
      .filter(Boolean)
      .join(' '),
  }
}

/** Per-entry controls: reorder within the group, or remove. Shared by a
 *  condition and a nested group (a group's own mode travels with it). The
 *  keyboard path — drag-and-drop is the addition, not the replacement. */
function EntryTools({
  path,
  count,
  what,
  actions,
}: {
  path: number[]
  /** How many entries the containing group holds, for the end stops. */
  count: number
  what: 'condition' | 'group'
  actions: GateActions
}) {
  const t = useT()
  const i = path[path.length - 1]
  const names =
    what === 'condition'
      ? {
          up: t('editor.visibleIf.moveUpCondition'),
          down: t('editor.visibleIf.moveDownCondition'),
          remove: t('editor.visibleIf.removeCondition'),
        }
      : {
          up: t('editor.visibleIf.moveUpGroup'),
          down: t('editor.visibleIf.moveDownGroup'),
          remove: t('editor.visibleIf.removeGroup'),
        }
  return (
    <div className="visible-if-tools">
      <button
        type="button"
        className="icon-btn"
        title={names.up}
        aria-label={names.up}
        disabled={i === 0}
        onClick={() => actions.move(path, -1)}
      >
        ↑
      </button>
      <button
        type="button"
        className="icon-btn"
        title={names.down}
        aria-label={names.down}
        disabled={i >= count - 1}
        onClick={() => actions.move(path, 1)}
      >
        ↓
      </button>
      <button
        type="button"
        className="remove-btn"
        title={names.remove}
        aria-label={names.remove}
        onClick={() => actions.remove(path)}
      >
        ×
      </button>
    </div>
  )
}

/** The field picker's three ranks, in the order the reviewer reads them. */
function targetGroups(): Array<[GateTargetGroup, string]> {
  return [
    ['same', t('editor.visibleIf.sameLevel')],
    ['ancestor', t('editor.visibleIf.ancestors')],
    ['elsewhere', t('editor.visibleIf.elsewhereGroup')],
  ]
}

/** One leaf condition: which field, then how its answer must match. */
function ConditionRow({
  cond,
  path,
  count,
  targets,
  actions,
  drag,
}: {
  cond: VisibleCondition
  path: number[]
  count: number
  targets: GateTarget[]
  actions: GateActions
  drag: GateDrag
}) {
  const t = useT()
  const target = targets.find((x) => x.value === cond.field)
  const values = optionsOf(target?.node)
  const isBoolean = target?.node.kind === 'boolean'
  // Only a boolean or an option list has a closed set of values to match; on
  // anything else `resolveEquals` would drop an `equals` anyway.
  const canMatchValues = isBoolean || values.length > 0
  // `equals: []` is "specific value, none chosen yet": a draft state that
  // blocks saving, not the same statement as "has any answer".
  const valueMode = cond.equals !== undefined
  const name = `visible-if-match-${path.join('-')}`
  // A condition holds nothing, so it is only ever a before/after target.
  const { handle, box, dragClass } = useEntryDrag(path, drag, actions, false)

  return (
    <div className={`visible-if-row ${dragClass} ${target ? '' : 'invalid'}`.trim()} {...box}>
      <span {...handle}>⠿</span>

      <div className="visible-if-target">
        <select
          className="schema-input"
          value={cond.field}
          // Switching the field drops the old `equals`: its values belong to
          // the field that is no longer watched.
          onChange={(e) => actions.setEntry(path, { field: e.target.value })}
        >
          {targetGroups().map(([group, label]) => {
            const inGroup = targets.filter((x) => x.group === group)
            if (inGroup.length === 0) return null
            return (
              <optgroup key={group} label={label}>
                {inGroup.map((x) => (
                  <option key={x.node.uid} value={x.value}>
                    {targetLabel(x)}
                  </option>
                ))}
              </optgroup>
            )
          })}
        </select>
        {/* Level/kind are already in the select's options; only the "no
            longer a legal target" case needs saying here. */}
        {!target && <span className="schema-hint">{t('editor.visibleIf.noLongerWatchable')}</span>}
      </div>

      <div className="visible-if-match">
        <label>
          <input
            type="radio"
            name={name}
            checked={!valueMode}
            onChange={() => actions.setEntry(path, { field: cond.field })}
          />
          <span>{t('editor.visibleIf.anyAnswer')}</span>
        </label>
        <label title={canMatchValues ? undefined : t('editor.visibleIf.onlyYesNoTitle')}>
          <input
            type="radio"
            name={name}
            checked={valueMode}
            disabled={!canMatchValues}
            onChange={() =>
              actions.setEntry(path, {
                field: cond.field,
                equals: [],
              })
            }
          />
          <span>{t('editor.visibleIf.specificValue')}</span>
        </label>

        {valueMode && isBoolean && (
          <select
            className="schema-input"
            value={cond.equals?.length ? (cond.equals[0] === false ? 'no' : 'yes') : ''}
            onChange={(e) =>
              actions.setEntry(path, {
                field: cond.field,
                equals: e.target.value === '' ? [] : [e.target.value === 'yes'],
              })
            }
          >
            <option value="" disabled>
              {t('editor.visibleIf.pickValue')}
            </option>
            <option value="yes">{t('editor.visibleIf.yes')}</option>
            <option value="no">{t('editor.visibleIf.no')}</option>
          </select>
        )}

        {valueMode && !isBoolean && (
          <div className="visible-if-values">
            {values.map((value) => {
              const checked = cond.equals?.includes(value) ?? false
              return (
                <label key={value}>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => {
                      const next = checked
                        ? (cond.equals ?? []).filter((v) => v !== value)
                        : [...(cond.equals ?? []), value]
                      actions.setEntry(path, { field: cond.field, equals: next })
                    }}
                  />
                  <span>{value}</span>
                </label>
              )
            })}
            <span className="schema-hint">
              {(cond.equals?.length ?? 0) === 0 ? t('editor.visibleIf.noValueChosen') : t('editor.visibleIf.anyTicked')}
            </span>
          </div>
        )}

        {!valueMode && (
          <span className="schema-hint">
            {isBoolean ? t('editor.visibleIf.anyAnswerYesNoHint') : t('editor.visibleIf.anyAnswerTextHint')}
            {!canMatchValues &&
              ` ${t('editor.visibleIf.noFixedValues', { kind: kindPhrase(target?.node) })}`}
          </span>
        )}
      </div>

      <EntryTools path={path} count={count} what="condition" actions={actions} />
    </div>
  )
}

/** One group of the gate: AND/OR control, indented entries, and add buttons —
 *  so a nested group is edited exactly like the root one, at any depth. */
function ConditionGroup({
  group,
  siblingCount,
  path,
  targets,
  actions,
  drag,
}: {
  group: VisibleIfSpec
  path: number[]
  /** Entries in the group this one sits in — for its own reorder stops. */
  siblingCount: number
  targets: GateTarget[]
  actions: GateActions
  drag: GateDrag
}) {
  const t = useT()
  const isRoot = path.length === 0
  // A group is a drop target in its own right: the point of the gesture is
  // moving a condition *into* another group.
  const { handle, box, dragClass } = useEntryDrag(path, drag, actions, true)

  return (
    <div
      className={[
        'visible-if-group',
        isRoot ? 'visible-if-group-root' : '',
        dragClass,
      ]
        .filter(Boolean)
        .join(' ')}
      {...box}
      // The root group is a valid drop destination but not itself movable.
      draggable={isRoot ? false : box.draggable}
    >
      {/* Nested groups always show their header (indent alone doesn't read as
          "group"); root only shows it once it has >1 entry, where AND/OR
          starts to mean something. */}
      {(!isRoot || group.conditions.length > 1) && (
        <div className="visible-if-mode">
          {!isRoot && <span {...handle}>⠿</span>}
          <span className="visible-if-mode-label">
            {isRoot ? t('editor.visibleIf.showWhen') : t('editor.visibleIf.groupLabel')}
          </span>
          <select
            className="schema-input"
            value={group.mode}
            onChange={(e) => actions.setMode(path, e.target.value === 'any' ? 'any' : 'all')}
          >
            <option value="all">{t('editor.visibleIf.modeAllOption')}</option>
            <option value="any">{t('editor.visibleIf.modeAnyOption')}</option>
          </select>
          {!isRoot && (
            <EntryTools path={path} count={siblingCount} what="group" actions={actions} />
          )}
        </div>
      )}

      {group.conditions.map((entry, i) => (
        <div className="visible-if-entry" key={actions.keyOf(entry)}>
          {i > 0 && (
            <span className="visible-if-joiner">
              {group.mode === 'all' ? t('editor.visibleIf.joinerAnd') : t('editor.visibleIf.joinerOr')}
            </span>
          )}
          {isConditionGroup(entry) ? (
            <ConditionGroup
              group={entry}
              path={[...path, i]}
              siblingCount={group.conditions.length}
              targets={targets}
              actions={actions}
              drag={drag}
            />
          ) : (
            <ConditionRow
              cond={entry}
              path={[...path, i]}
              count={group.conditions.length}
              targets={targets}
              actions={actions}
              drag={drag}
            />
          )}
        </div>
      ))}

      {group.conditions.length === 0 && (
        <span className="schema-hint">{t('editor.visibleIf.emptyGroup')}</span>
      )}

      <div className="visible-if-group-foot">
        {/* Nested group's add buttons sit close to the parent's; label
            clarifies which one a click lands in. */}
        {!isRoot && <span className="visible-if-mode-label">{t('editor.visibleIf.addToGroup')}</span>}
        <button
          type="button"
          className="add-btn"
          title={isRoot ? t('editor.visibleIf.addConditionTitle') : t('editor.visibleIf.addConditionGroupTitle')}
          onClick={() => actions.add(path, { field: targets[0].value })}
        >
          {t('editor.visibleIf.addCondition')}
        </button>
        <button
          type="button"
          className="add-btn"
          title={isRoot ? t('editor.visibleIf.addGroupRootTitle') : t('editor.visibleIf.addGroupNestedTitle')}
          onClick={() =>
            actions.add(path, {
              mode: group.mode === 'all' ? 'any' : 'all',
              conditions: [],
            })
          }
        >
          {t('editor.visibleIf.addGroup')}
        </button>
      </div>
    </div>
  )
}

// [impl->req~edt-60~1]
/** Editor for one node's `visibleIf` gate. Modeled on `SchemaInfoDialog`
 *  (shared `.modal*` classes, closable by ×/Escape/outside-click) but with
 *  Cancel/Save: the draft lives here and hits the store in one `updateNode`
 *  on Save, so the undo stack doesn't see every intermediate click. */
export function VisibleIfDialog({
  node,
  nodePath,
  siblings,
  ancestors,
  nodes,
  onClose,
}: VisibleIfDialogProps) {
  const t = useT()
  const updateNode = useEditorStore((s) => s.updateNode)
  const [draft, setDraft] = useState<VisibleIfSpec | null>(node.visibleIf)

  // Stable React keys per draft entry without polluting saved `VisibleIfSpec` objects.
  const entryKeysRef = useRef<{ map: WeakMap<object, number>; next: number }>({
    map: new WeakMap(),
    next: 1,
  })
  const keyOf = (entry: VisibleIfEntry): number => {
    const { map } = entryKeysRef.current
    let id = map.get(entry)
    if (id === undefined) {
      id = entryKeysRef.current.next++
      map.set(entry, id)
    }
    return id
  }
  const copyAncestorKeys = (oldRoot: VisibleIfSpec, newRoot: VisibleIfSpec, path: number[]) => {
    for (let depth = 1; depth <= path.length; depth++) {
      const subPath = path.slice(0, depth)
      const oldEntry = entryAt(oldRoot, subPath)
      const newEntry = entryAt(newRoot, subPath)
      if (oldEntry && newEntry && oldEntry !== newEntry) {
        entryKeysRef.current.map.set(newEntry, keyOf(oldEntry))
      }
    }
  }

  // Drag state is a transient gesture, not part of the draft — never reaches
  // the store even on Save.
  const [dragPath, setDragPath] = useState<number[] | null>(null)
  const [dropTarget, setDropTarget] = useState<GateDropTarget | null>(null)
  const drag: GateDrag = {
    path: dragPath,
    target: dropTarget,
    setPath: setDragPath,
    setTarget: setDropTarget,
  }

  const targets = buildTargets(siblings, ancestors, nodePath, nodes, node.uid)
  const root = draft ?? { mode: 'all' as const, conditions: [] }

  // Every edit goes through the path helpers, replacing the draft wholesale —
  // the store's own copy stays untouched until Save.
  const actions: GateActions = {
    setMode: (path, mode) => {
      const next = setModeAt(root, path, mode)
      copyAncestorKeys(root, next, path)
      setDraft(next)
    },
    setEntry: (path, entry) => {
      const prev = entryAt(root, path)
      if (prev) entryKeysRef.current.map.set(entry, keyOf(prev))
      const next = replaceEntryAt(root, path, entry)
      copyAncestorKeys(root, next, path.slice(0, -1))
      setDraft(next)
    },
    remove: (path) => {
      const removed = removeEntryAt(root, path)
      copyAncestorKeys(root, removed, path.slice(0, -1))
      setDraft(pruneEmptyGroups(removed))
    },
    add: (path, entry) => {
      const next = addEntryAt(root, path, entry)
      copyAncestorKeys(root, next, path)
      setDraft(next)
    },
    move: (path, delta) => {
      const next = moveEntryAt(root, path, delta)
      copyAncestorKeys(root, next, path.slice(0, -1))
      setDraft(next)
    },
    // Deliberately not pruned: emptying a group by drag shouldn't delete it
    // while the reviewer is still filling it in. Save prunes what's abandoned.
    moveTo: (from, to, position) => {
      const next = moveEntryTo(root, from, to, position)
      copyAncestorKeys(root, next, from.slice(0, -1))
      copyAncestorKeys(root, next, position === 'inside' ? to : to.slice(0, -1))
      setDraft(next)
    },
    keyOf,
  }

  const incomplete = hasEmptyValueCondition(draft)
  const save = () => {
    if (incomplete) return
    updateNode(node.uid, { visibleIf: pruneEmptyGroups(draft) })
    onClose()
  }

  return (
    <Modal onClose={onClose} className="visible-if-dialog" aria-label={t('editor.visibleIf.dialogLabel')}>
      <div className="modal-head">
        <strong>{t('editor.visibleIf.heading', { name: node.name || t('editor.visibleIf.thisField') })}</strong>
        <button
          type="button"
          className="icon-btn"
          onClick={onClose}
          aria-label={t('common.close')}
          title={t('editor.visibleIf.closeTitle')}
        >
          ×
        </button>
      </div>
      <div className="modal-body">
        <p className="visible-if-context">
          {nodePath.join(' / ') || node.name}
          <span className="visible-if-kind">{kindLabel(node)}</span>
        </p>

        {targets.length === 0 ? (
          <p className="schema-hint">{t('editor.visibleIf.nothingToGate')}</p>
        ) : (
          <>
            <ConditionGroup
              group={root}
              path={[]}
              siblingCount={0}
              targets={targets}
              actions={actions}
              drag={drag}
            />

            {usesElsewhere(root, targets) && (
              <p className="schema-hint visible-if-elsewhere-note">{t('editor.visibleIf.elsewhereNote')}</p>
            )}

            <p className="visible-if-summary">{describeVisibleIfFull(pruneEmptyGroups(draft))}</p>
          </>
        )}
      </div>
      <div className="visible-if-actions">
        {/* Left of Cancel/Save: a separate outcome, not a step towards one —
            and it throws work away, so it states what it removes. */}
        <div className="visible-if-clear">
          <button
            type="button"
            onClick={() => setDraft(null)}
            disabled={draft === null}
            title={t('editor.visibleIf.clearTitle')}
          >
            {t('editor.visibleIf.always')}
          </button>
          <span className="schema-hint">
            {draft === null ? t('editor.visibleIf.clearHintNone') : t('editor.visibleIf.clearHint')}
          </span>
        </div>
        <button type="button" onClick={onClose} title={t('editor.visibleIf.cancelTitle')}>
          {t('common.cancel')}
        </button>
        <button
          type="button"
          className="primary"
          onClick={save}
          disabled={incomplete}
          title={incomplete ? t('editor.visibleIf.noValueChosen') : t('editor.visibleIf.saveTitle')}
        >
          {t('common.save')}
        </button>
      </div>
    </Modal>
  )
}
