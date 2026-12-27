// [impl->req~ui-190~1]
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useStore } from '../state/store'
import { buildGraph, csv, defaultGraphSeat, graphTrees, type GraphNodeType } from '../model/graph'
import { graphStats } from '../model/graphStats'
import { loadGraphFilters, saveGraphFilters } from '../state/resultSettings'
import { GraphQueryBox } from './GraphQueryBox'
import { GraphQueryHelp } from './GraphQueryHelp'
import { cypherProps } from '../model/graphSuggest'
import { indexGraph, neighbours, parseQuery, selectSubgraph, type GraphQuery, type SubGraph } from '../model/graphQuery'
import { CypherError, cypherSubgraph, isCypher, parseCypher, type CypherQuery } from '../model/graphCypher'
import { buildScene, type Scene } from './graphCanvas'
import { useT } from '../i18n'
import { ExportGraphDialog } from './ExportGraphDialog'
import { GraphSeatSelect } from './GraphSeatSelect'
import { GraphDownload, type SaveResult } from './GraphDownload'
import { imageFrame, sceneToPng, sceneToSvg, type ImageArea, type ImageFormat } from './graphImage'
import { saveExportFile } from './exportHelpers'
import { GraphLegend } from './GraphLegend'
import { GraphSidePanel, PagedList } from './GraphSidePanel'
import { readPalette, useGraphLayoutWorker } from './useGraphLayoutWorker'
import { CYPHER_TIMEOUT_MS, useCypherWorker } from './useCypherWorker'
import { useGraphCanvasInteraction } from './useGraphCanvasInteraction'

export { CYPHER_TIMEOUT_MS }

const NOTHING: SubGraph = { nodes: [], edges: [], seeds: new Set() }

export function GraphView({ onClose }: { onClose: () => void }) {
  const project = useStore((s) => s.project)
  const theme = useStore((s) => s.theme)
  const selectPaper = useStore((s) => s.selectPaper)
  const t = useT()
  const [seat, setSeat] = useState(() => (project ? defaultGraphSeat(project) : '1'))
  const [listOpen, setListOpen] = useState(false)
  const [input, setInput] = useState('')
  const [query, setQuery] = useState<GraphQuery | CypherQuery>(() => parseQuery(''))
  const [extra, setExtra] = useState<string[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [hidden, setHidden] = useState(() => loadGraphFilters().edges)
  const [hiddenTypes, setHiddenTypes] = useState<GraphNodeType[]>(() => loadGraphFilters().nodeTypes)
  const [statsOpen, setStatsOpen] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const [note, setNote] = useState<SaveResult>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const view = useRef({ x: 0, y: 0, k: 1 }).current
  const sceneRef = useRef<Scene | null>(null)

  const index = useMemo(
    () => indexGraph(project ? buildGraph(project, graphTrees(project, seat)) : { nodes: [], edges: [] }),
    [project, seat],
  )
  const fieldNames = useMemo(
    () => [...new Set(index.graph.nodes.flatMap((n) => (n.type === 'Choice' && n.field ? [n.field.split('/').pop()!] : [])))].sort(),
    [index],
  )
  const propNames = useMemo(() => cypherProps(index.graph.nodes.flatMap((n) => Object.keys(n.values))), [index])

  const { result, running, error, setError, setPending } = useCypherWorker({
    graph: index.graph,
    query,
    setQuery,
  })

  const found = useMemo(
    () => (result ? cypherSubgraph(index, result, extra) : 'chains' in query ? NOTHING : selectSubgraph(index, query, extra)),
    [index, query, result, extra],
  )
  // [impl->req~ui-390~1]
  const sub = useMemo(() => {
    if (hiddenTypes.length === 0) return found
    const nodes = found.nodes.filter((n) => !hiddenTypes.includes(n.type))
    const keep = new Set(nodes.map((n) => n.id))
    return { nodes, edges: found.edges.filter((e) => keep.has(e.source) && keep.has(e.target)), seeds: found.seeds }
  }, [found, hiddenTypes])
  const stats = useMemo(() => (statsOpen ? graphStats(sub) : null), [statsOpen, sub])
  useEffect(() => saveGraphFilters({ edges: hidden, nodeTypes: hiddenTypes }), [hidden, hiddenTypes])
  const scene = useMemo(
    () => buildScene(sub, 'chains' in query || query.terms.length > 0, sceneRef.current, (id) => neighbours(index, id)),
    [sub, query, index],
  )

  const { layout, palette, requestDraw, size, resetView, zoom } = useGraphLayoutWorker({
    canvasRef,
    scene,
    sceneRef,
    view,
    theme,
    selected,
    hidden,
  })

  const reveal = (ids: string[]) => {
    const add = ids.filter((id) => !scene.indexOf.has(id))
    if (add.length > 0) setExtra((prev) => [...prev, ...add])
  }

  const pointer = useGraphCanvasInteraction({
    canvasRef,
    scene,
    view,
    index,
    layout,
    requestDraw,
    onSelect: setSelected,
    onReveal: reveal,
  })

  useEffect(() => {
    if (exportOpen || helpOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose, exportOpen, helpOpen])

  if (!project) return null
  const node = selected ? index.byId.get(selected) : undefined

  const run = (e: FormEvent) => {
    e.preventDefault()
    try {
      if (isCypher(input)) setPending(parseCypher(input))
      else {
        setPending(null)
        setQuery(parseQuery(input))
      }
    } catch (err) {
      if (!(err instanceof CypherError)) throw err
      setError(err)
      return
    }
    setError(null)
    setExtra([])
    setSelected(null)
  }

  const focusNode = (id: string) => {
    reveal([id])
    setSelected(id)
    const i = scene.indexOf.get(id)
    if (i === undefined || Number.isNaN(scene.xs[i])) return
    const { w, h } = size()
    view.x = w / 2 - scene.xs[i] * view.k
    view.y = h / 2 - scene.ys[i] * view.k
    requestDraw()
  }

  // [impl->req~ui-260~1]
  const saveImage = async (format: ImageFormat, area: ImageArea): Promise<SaveResult> => {
    const canvas = canvasRef.current
    const s = sceneRef.current
    if (!canvas || !s) return null
    return saveExportFile(
      `knowledge-graph.${format}`,
      format,
      async () => {
        const frame = imageFrame(s, view, canvas.clientWidth, canvas.clientHeight, area)
        palette.current ??= readPalette(canvas)
        const background = getComputedStyle(canvas).getPropertyValue('--bg').trim() || '#ffffff'
        return format === 'svg'
          ? sceneToSvg(s, frame, palette.current, background)
          : sceneToPng(s, frame, palette.current, background, window.devicePixelRatio || 1)
      },
      t,
    )
  }

  // [impl->req~ui-350~1]
  const saveRows = async () => {
    if (!result) return
    const res = await saveExportFile(
      'cypher-results.csv',
      'csv',
      () => csv([result.columns, ...result.rows.map((r) => r.map((v) => String(v ?? '')))]),
      t,
    )
    if (res) setNote(res)
  }

  return (
    <>
      <div className="result-pane">
        <div className="graph-toolbar">
          <form className="graph-query" onSubmit={run} role="search">
            <GraphQueryBox
              value={input}
              onChange={setInput}
              fields={fieldNames}
              props={propNames}
              placeholder={t('graphView.placeholder')}
              label={t('graphView.query')}
              describedBy="graph-query-help"
              hideLiveError={error !== null}
            />
            <button type="submit">{t('graphView.run')}</button>
            <button
              type="button"
              className="graph-query-help"
              onClick={() => setHelpOpen(true)}
              aria-label={t('graphView.helpOpen')}
              title={t('graphView.helpOpen')}
            >
              ?
            </button>
          </form>
          <GraphSeatSelect project={project} value={seat} onChange={setSeat} />
          <button type="button" onClick={() => setExportOpen(true)}>
            {t('graphView.export')}
          </button>
          <div className="graph-zoom" role="group" aria-label={t('graphView.zoom')}>
            <button type="button" onClick={() => zoom(1.25)} aria-label={t('graphView.zoomIn')} title={t('graphView.zoomIn')}>
              +
            </button>
            <button type="button" onClick={() => zoom(0.8)} aria-label={t('graphView.zoomOut')} title={t('graphView.zoomOut')}>
              −
            </button>
            <button type="button" onClick={resetView}>
              {t('graphView.reset')}
            </button>
          </div>
        </div>
        <GraphLegend
          graph={index.graph}
          hidden={hidden}
          hiddenTypes={hiddenTypes}
          onToggleEdge={(bit) => setHidden((h) => h ^ bit)}
          onToggleNodeType={(type) => setHiddenTypes((h) => (h.includes(type) ? h.filter((x) => x !== type) : [...h, type]))}
        />
        <p id="graph-query-help" className="graph-hint">
          {t('graphView.help')} {t('graphView.cypherHelp')}
        </p>
        {error && (
          <p className="graph-hint graph-error" role="alert">
            {t('graphView.cypher.error', { message: t(error.key, error.params) })}
          </p>
        )}
        <p className="graph-hint" role="status">
          {running
            ? t('graphView.cypher.running')
            : sub.nodes.length === 0
              ? t('graphView.empty')
              : t('graphView.count', { nodes: sub.nodes.length, edges: sub.edges.length })}
        </p>
        <div className="graph-body">
          <div className="graph-stage">
            <canvas
              ref={canvasRef}
              className="graph-canvas"
              role="img"
              aria-label={t('graphView.count', { nodes: sub.nodes.length, edges: sub.edges.length })}
              onPointerDown={pointer.onPointerDown}
              onPointerMove={pointer.onPointerMove}
              onPointerUp={pointer.onPointerUp}
              onPointerCancel={pointer.onPointerUp}
              onDoubleClick={pointer.onDoubleClick}
            />
            <GraphDownload disabled={sub.nodes.length === 0} onSave={saveImage} />
          </div>
          <button
            type="button"
            className="graph-nodes-toggle"
            aria-expanded={listOpen}
            aria-controls="graph-nodes-drawer"
            onClick={() => setListOpen((o) => !o)}
          >
            {t('graphView.nodes')} ({sub.nodes.length})
          </button>
          {listOpen && (
            <nav id="graph-nodes-drawer" className="graph-nodes" aria-label={t('graphView.nodes')}>
              <PagedList
                items={sub.nodes}
                render={(n) => (
                  <li key={n.id}>
                    <button type="button" aria-pressed={selected === n.id} onClick={() => focusNode(n.id)}>
                      <span className="graph-hint">{t(`graphView.type.${n.type}` as const)} </span>
                      <span dir="auto">{n.label}</span>
                    </button>
                  </li>
                )}
              />
            </nav>
          )}
          <GraphSidePanel
            statsOpen={statsOpen}
            onToggleStats={setStatsOpen}
            stats={stats}
            result={result}
            note={note}
            onSaveRows={() => void saveRows()}
            node={node}
            index={index}
            onFocusNode={focusNode}
            onReveal={reveal}
            onOpenPaper={(paperId) => {
              selectPaper(paperId)
              onClose()
            }}
          />
        </div>
      </div>
      {helpOpen && <GraphQueryHelp onClose={() => setHelpOpen(false)} />}
      {exportOpen && <ExportGraphDialog onClose={() => setExportOpen(false)} />}
    </>
  )
}
