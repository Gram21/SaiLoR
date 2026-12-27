import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { layoutHost, type LayoutFrame, type LayoutMessage } from '../model/graphLayout'
import { drawScene, fitView, selectNode, zoomAt, type Palette, type Scene, type View } from './graphCanvas'
import { EDGE_VARS } from './GraphLegend'

export function readPalette(el: Element): Palette {
  const css = getComputedStyle(el)
  const v = (name: string) => css.getPropertyValue(name).trim()
  return {
    edges: EDGE_VARS.map(v),
    text: v('--text'),
    selected: v('--danger'),
    groups: [v('--accent'), v('--ok'), v('--progress'), v('--ai-mark')],
  }
}

/**
 * Runs the graph force-layout worker (or inline `layoutHost` under jsdom),
 * schedules canvas redraws, and synchronizes scene/selection/theme updates.
 */
export function useGraphLayoutWorker({
  canvasRef,
  scene,
  sceneRef,
  view,
  theme,
  selected,
  hidden,
}: {
  canvasRef: RefObject<HTMLCanvasElement | null>
  scene: Scene
  sceneRef: RefObject<Scene | null>
  view: View
  theme: string
  selected: string | null
  hidden: number
}) {
  const layout = useRef<(m: LayoutMessage) => void>(() => {})
  const gen = useRef(0)
  const frame = useRef(0)
  const palette = useRef<Palette | null>(null)

  const requestDraw = useCallback(() => {
    if (frame.current) return
    frame.current = requestAnimationFrame(() => {
      frame.current = 0
      const c = canvasRef.current
      const s = sceneRef.current
      const ctx = c?.getContext('2d')
      if (!c || !s || !ctx) return
      const dpr = window.devicePixelRatio || 1
      const w = c.clientWidth
      const h = c.clientHeight
      if (c.width !== Math.round(w * dpr)) c.width = Math.round(w * dpr)
      if (c.height !== Math.round(h * dpr)) c.height = Math.round(h * dpr)
      palette.current ??= readPalette(c)
      drawScene(ctx, s, view, w, h, dpr, palette.current)
    })
  }, [canvasRef, sceneRef, view])

  useEffect(() => {
    const onFrame = (f: LayoutFrame) => {
      const s = sceneRef.current
      if (!s || f.gen !== gen.current) return
      s.xs = f.x
      s.ys = f.y
      s.version++
      requestDraw()
    }
    // jsdom has no Worker; there the layout runs inline with the same code.
    const worker =
      typeof Worker === 'undefined'
        ? undefined
        : new Worker(new URL('../model/graphLayout.worker.ts', import.meta.url), { type: 'module' })
    if (worker) worker.onmessage = (e: MessageEvent<LayoutFrame>) => onFrame(e.data)
    const send = worker ? (m: LayoutMessage) => worker.postMessage(m) : layoutHost(onFrame)
    layout.current = send
    const canvas = canvasRef.current
    const resize = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(requestDraw)
    if (canvas) resize?.observe(canvas)
    return () => {
      send({ type: 'stop' })
      worker?.terminate()
      resize?.disconnect()
      cancelAnimationFrame(frame.current)
      frame.current = 0
    }
  }, [canvasRef, sceneRef, requestDraw])

  // [impl->req~ui-220~1]
  useEffect(() => {
    palette.current = null
    requestDraw()
  }, [theme, requestDraw])

  useEffect(() => {
    sceneRef.current = scene
    gen.current++
    const placed = scene.xs.some((x) => !Number.isNaN(x))
    layout.current({
      type: 'start',
      gen: gen.current,
      x: scene.xs,
      y: scene.ys,
      links: scene.edges,
      alpha: placed ? 0.5 : 1,
    })
    requestDraw()
  }, [scene, sceneRef, requestDraw])

  useEffect(() => {
    scene.hidden = hidden
    scene.hover = -1
    selectNode(scene, selected === null ? -1 : (scene.indexOf.get(selected) ?? -1))
    requestDraw()
  }, [scene, selected, hidden, requestDraw])

  const size = useCallback(
    () => ({ w: canvasRef.current?.clientWidth ?? 0, h: canvasRef.current?.clientHeight ?? 0 }),
    [canvasRef],
  )

  const resetView = useCallback(() => {
    const { w, h } = size()
    fitView(view, sceneRef.current, w, h)
    requestDraw()
  }, [size, view, sceneRef, requestDraw])

  useLayoutEffect(resetView, [resetView])

  const zoom = useCallback(
    (factor: number) => {
      const { w, h } = size()
      zoomAt(view, w / 2, h / 2, factor)
      requestDraw()
    },
    [size, view, requestDraw],
  )

  return { layout, palette, requestDraw, size, resetView, zoom }
}
