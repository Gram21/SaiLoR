import { useT } from '../i18n'
import { NODE_TYPES, type Graph, type GraphNodeType } from '../model/graph'
import { EDGE_DASH, EDGE_TYPES } from './graphCanvas'

export const EDGE_VARS = ['--graph-answer', '--graph-authored', '--graph-venue', '--graph-keyword', '--graph-cites'] as const

interface GraphLegendProps {
  graph: Graph
  hidden: number
  hiddenTypes: GraphNodeType[]
  onToggleEdge: (bit: number) => void
  onToggleNodeType: (type: GraphNodeType) => void
}

/** Edge-type and node-type visibility toggles for the knowledge graph view. */
export function GraphLegend({ graph, hidden, hiddenTypes, onToggleEdge, onToggleNodeType }: GraphLegendProps) {
  const t = useT()
  return (
    <>
      {/* [impl->req~ui-220~1] */}
      <fieldset className="graph-legend">
        <legend>{t('graphView.relations')}</legend>
        {EDGE_TYPES.map((type, i) => (
          <label key={type}>
            <input type="checkbox" checked={!(hidden & (1 << i))} onChange={() => onToggleEdge(1 << i)} />
            <svg width="28" height="8" aria-hidden="true">
              <line
                x1="0"
                y1="4"
                x2="28"
                y2="4"
                style={{ stroke: `var(${EDGE_VARS[i]})` }}
                strokeWidth="2"
                strokeDasharray={EDGE_DASH[i].join(' ') || undefined}
              />
            </svg>
            {t(`graphView.edge.${type}` as const)}
          </label>
        ))}
      </fieldset>
      <fieldset className="graph-legend">
        <legend>{t('graphView.nodeTypes')}</legend>
        {NODE_TYPES.filter((type) => graph.nodes.some((n) => n.type === type)).map((type) => (
          <label key={type}>
            <input
              type="checkbox"
              checked={!hiddenTypes.includes(type)}
              onChange={() => onToggleNodeType(type)}
            />
            {t(`graphView.type.${type}` as const)}
          </label>
        ))}
      </fieldset>
    </>
  )
}
