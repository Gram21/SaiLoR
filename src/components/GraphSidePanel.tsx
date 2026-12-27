import { useState, type ReactNode } from 'react'
import { useT } from '../i18n'
import { NODE_TYPES, type GraphNode } from '../model/graph'
import { MAX_ROWS, type CypherOutput } from '../model/graphCypher'
import { neighbours, type GraphIndex } from '../model/graphQuery'
import type { GraphStats } from '../model/graphStats'
import type { SaveResult } from './GraphDownload'

const LIST_PAGE = 200

/** Renders LIST_PAGE items at a time, so the accessible lists stay fast for huge graphs. */
export function PagedList<T>({ items, render }: { items: T[]; render: (item: T, i: number) => ReactNode }) {
  const t = useT()
  const [cap, setCap] = useState(LIST_PAGE)
  return (
    <>
      <ul className="graph-list">{items.slice(0, cap).map(render)}</ul>
      {items.length > cap && (
        <button type="button" onClick={() => setCap((c) => c + LIST_PAGE)}>
          {t('graphView.more', { shown: cap, total: items.length })}
        </button>
      )}
    </>
  )
}

interface GraphSidePanelProps {
  statsOpen: boolean
  onToggleStats: (open: boolean) => void
  stats: GraphStats | null
  result: CypherOutput | null
  note: SaveResult
  onSaveRows: () => void
  node: GraphNode | undefined
  index: GraphIndex
  onFocusNode: (id: string) => void
  onReveal: (ids: string[]) => void
  onOpenPaper: (paperId: string) => void
}

/** Right-hand sidebar of `GraphView`: graph statistics, Cypher result table, and selected node details. */
export function GraphSidePanel({
  statsOpen,
  onToggleStats,
  stats,
  result,
  note,
  onSaveRows,
  node,
  index,
  onFocusNode,
  onReveal,
  onOpenPaper,
}: GraphSidePanelProps) {
  const t = useT()

  return (
    <aside className="graph-side">
      <details className="graph-stats" open={statsOpen} onToggle={(e) => onToggleStats(e.currentTarget.open)}>
        <summary>{t('graphView.stats')}</summary>
        {stats && (
          <>
            <dl className="graph-values">
              <dt>{t('graphView.stats.nodes')}</dt>
              <dd>{stats.nodes}</dd>
              <dt>{t('graphView.stats.edges')}</dt>
              <dd>{stats.edges}</dd>
              <dt>{t('graphView.stats.degree')}</dt>
              <dd>{stats.averageDegree}</dd>
              <dt>{t('graphView.stats.components')}</dt>
              <dd>{stats.components}</dd>
              <dt>{t('graphView.stats.largest')}</dt>
              <dd>{stats.largest}</dd>
              {NODE_TYPES.filter((type) => stats.byType[type]).map((type) => (
                <div key={type}>
                  <dt>{t(`graphView.type.${type}` as const)}</dt>
                  <dd>{stats.byType[type]}</dd>
                </div>
              ))}
            </dl>
            {stats.hubs.length > 0 && (
              <>
                <h4>{t('graphView.stats.hubs')}</h4>
                <ul className="graph-list">
                  {stats.hubs.map((h) => (
                    <li key={h.node.id}>
                      <button type="button" onClick={() => onFocusNode(h.node.id)}>
                        <span className="graph-hint">{h.degree} </span>
                        <span dir="auto">{h.node.label}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
      </details>

      {result && (
        <section aria-labelledby="graph-results-title">
          <h3 id="graph-results-title">{t('graphView.cypher.results', { count: result.rows.length })}</h3>
          {result.truncated && <p className="graph-hint">{t('graphView.cypher.truncated', { max: MAX_ROWS })}</p>}
          {result.rows.length > LIST_PAGE && <p className="graph-hint">{t('graphView.cypher.shown', { shown: LIST_PAGE })}</p>}
          <button type="button" onClick={onSaveRows}>
            {t('graphView.cypher.saveCsv')}
          </button>
          {note && (
            <p className={note.ok ? 'graph-hint' : 'graph-hint graph-error'} role="status">
              {note.text}
            </p>
          )}
          <div className="graph-results">
            <table>
              <thead>
                <tr>
                  {result.columns.map((c, i) => (
                    <th key={i} scope="col" dir="auto">
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.rows.slice(0, LIST_PAGE).map((row, r) => (
                  <tr key={r}>
                    {row.map((v, c) => (
                      <td key={c} dir="auto">
                        {v}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {node ? (
        <section aria-labelledby="graph-detail-title">
          <h3 id="graph-detail-title" dir="auto">
            {node.label}
          </h3>
          <p className="graph-hint">
            {t(`graphView.type.${node.type}` as const)}
            {node.field ? ` · ${node.field}` : ''}
          </p>
          <dl className="graph-values">
            {node.doi && (
              <>
                <dt>DOI</dt>
                <dd>{node.doi}</dd>
              </>
            )}
            {node.year !== undefined && (
              <>
                <dt>{t('graphView.year')}</dt>
                <dd>{node.year}</dd>
              </>
            )}
            {Object.entries(node.values).map(([f, vs]) => (
              <div key={f}>
                <dt>{f}</dt>
                <dd dir="auto">{vs.join('; ')}</dd>
              </div>
            ))}
          </dl>
          <button type="button" onClick={() => onReveal(neighbours(index, node.id))}>
            {t('graphView.expand')}
          </button>
          {node.type === 'Paper' && (
            <button type="button" onClick={() => onOpenPaper(node.id.slice('paper:'.length))}>
              {t('graphView.openPaper')}
            </button>
          )}
          <h4>{t('graphView.neighbours')}</h4>
          <PagedList
            key={node.id}
            items={index.adjacent.get(node.id) ?? []}
            render={(e, i) => {
              const other = e.source === node.id ? e.target : e.source
              return (
                <li key={i}>
                  <button type="button" onClick={() => onFocusNode(other)}>
                    <span className="graph-hint">{e.field ?? e.type} </span>
                    <span dir="auto">{index.byId.get(other)?.label}</span>
                  </button>
                </li>
              )
            }}
          />
        </section>
      ) : (
        <p className="graph-hint">{t('graphView.noSelection')}</p>
      )}
    </aside>
  )
}
