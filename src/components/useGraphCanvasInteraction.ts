import { useEffect, useRef, type MouseEvent, type PointerEvent, type RefObject } from 'react'
import { useT } from '../i18n'
import { neighbours, type GraphIndex } from '../model/graphQuery'
import type { LayoutMessage } from '../model/graphLayout'
import { edgeAt, hitTest, zoomAt, type Scene, type View } from './graphCanvas'

/**
 * Handles wheel zooming, node dragging, viewport panning, hover tooltips,
 * click selection, and double-click neighbour expansion on the graph canvas.
 */
export function useGraphCanvasInteraction({
  canvasRef,
  scene,
  view,
  index,
  layout,
  requestDraw,
  onSelect,
  onReveal,
}: {
  canvasRef: RefObject<HTMLCanvasElement | null>
  scene: Scene
  view: View
  index: GraphIndex
  layout: RefObject<(m: LayoutMessage) => void>
  requestDraw: () => void
  onSelect: (id: string) => void
  onReveal: (ids: string[]) => void
}) {
  const t = useT()
  const drag = useRef<{ i: number; x: number; y: number; moved: boolean } | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const r = canvas.getBoundingClientRect()
      zoomAt(view, e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * 0.002))
      requestDraw()
    }
    canvas.addEventListener('wheel', onWheel, { passive: false })
    return () => canvas.removeEventListener('wheel', onWheel)
  }, [canvasRef, view, requestDraw])

  const toWorld = (e: { clientX: number; clientY: number }) => {
    const r = canvasRef.current!.getBoundingClientRect()
    return [(e.clientX - r.left - view.x) / view.k, (e.clientY - r.top - view.y) / view.k] as const
  }

  const nodeAt = (e: { clientX: number; clientY: number }) => hitTest(scene, ...toWorld(e), view.k)

  const onPointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    drag.current = { i: nodeAt(e), x: e.clientX, y: e.clientY, moved: false }
    e.currentTarget.setPointerCapture?.(e.pointerId)
  }

  const onPointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current
    if (!d) {
      const n = index.byId.get(scene.ids[nodeAt(e)])
      const hover = n ? -1 : edgeAt(scene, ...toWorld(e), view.k)
      const edge = scene.edgeList[hover]
      const title = n
        ? `${t(`graphView.type.${n.type}` as const)}: ${n.label}`
        : edge
          ? t('graphView.edgeTitle', {
              type: t(`graphView.edge.${edge.type}` as const) + (edge.field ? ` (${edge.field})` : ''),
              source: index.byId.get(edge.source)?.label ?? '',
              target: index.byId.get(edge.target)?.label ?? '',
            })
          : ''
      if (e.currentTarget.title !== title) e.currentTarget.title = title
      if (scene.hover !== hover) {
        scene.hover = hover
        requestDraw()
      }
      return
    }
    const dx = e.clientX - d.x
    const dy = e.clientY - d.y
    if (!d.moved && Math.hypot(dx, dy) < 4) return
    d.moved = true
    if (d.i >= 0) {
      const [wx, wy] = toWorld(e)
      scene.xs[d.i] = wx
      scene.ys[d.i] = wy
      scene.version++
      layout.current({ type: 'drag', i: d.i, x: wx, y: wy })
    } else {
      view.x += dx
      view.y += dy
      d.x = e.clientX
      d.y = e.clientY
    }
    requestDraw()
  }

  const onPointerUp = () => {
    const d = drag.current
    drag.current = null
    if (!d || d.i < 0) return
    if (!d.moved) onSelect(scene.ids[d.i])
    else layout.current({ type: 'release', i: d.i })
  }

  const onDoubleClick = (e: MouseEvent<HTMLCanvasElement>) => {
    const i = nodeAt(e)
    if (i >= 0) onReveal(neighbours(index, scene.ids[i]))
  }

  return { onPointerDown, onPointerMove, onPointerUp, onDoubleClick }
}
