// [impl->req~edt-100~1]
import { useMemo, useState } from 'react'
import { useEditorStore, pendingSchemaMoves, brokenGateFields } from '../state/editorStore'
import { useT } from '../i18n'
import { SchemaNodeRow, type DropTarget } from './SchemaNodeRow'
import '../styles/schema-editor.css'

/** Stable identity so the root rows don't remount on every render. */
const EMPTY_PATH: string[] = []

/** Visual editor for the annotation schema: a nested, drag-reorderable field tree. */
export function SchemaTreeEditor() {
  const t = useT()
  const nodes = useEditorStore((s) => s.nodes)
  const savedNodes = useEditorStore((s) => s.savedNodes)
  const keepHidden = useEditorStore((s) => s.keepHidden)
  const addNode = useEditorStore((s) => s.addNode)

  // Drag state is local: it is transient UI, not part of the saved draft.
  const [dragUid, setDragUid] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null)

  const pendingMovesByUid = useMemo(
    () => new Map(pendingSchemaMoves(savedNodes, nodes, keepHidden).map((m) => [m.uid, m])),
    [savedNodes, nodes, keepHidden],
  )
  const brokenGatesByUid = useMemo(() => brokenGateFields(nodes), [nodes])

  const endDrag = () => {
    setDragUid(null)
    setDropTarget(null)
  }

  // Only clear the indicator if it still points at the row we are leaving: the
  // new row's dragover already fires before the old row's dragleave.
  const leaveRow = (uid: string) =>
    setDropTarget((target) => (target && target.uid === uid ? null : target))

  if (nodes.length === 0) {
    return (
      <div className="schema-editor">
        <div className="schema-empty">
          <p>{t('editor.schema.empty')}</p>
          <button type="button" className="add-btn" onClick={() => addNode(null)} title={t('editor.schema.addRootTitle')}>
            {t('editor.schema.addField')}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="schema-editor">
      <div className="schema-tree">
        {nodes.map((node) => (
          <SchemaNodeRow
            key={node.uid}
            node={node}
            allNodes={nodes}
            pendingMovesByUid={pendingMovesByUid}
            brokenGatesByUid={brokenGatesByUid}
            ancestors={EMPTY_PATH}
            inDragged={false}
            dragUid={dragUid}
            dropTarget={dropTarget}
            onDragStart={setDragUid}
            onDragEnd={endDrag}
            onDragOverRow={setDropTarget}
            onDragLeaveRow={leaveRow}
          />
        ))}
      </div>
      <button type="button" className="add-btn schema-add-root" onClick={() => addNode(null)} title={t('editor.schema.addRootTitle')}>
        {t('editor.schema.addField')}
      </button>
    </div>
  )
}
