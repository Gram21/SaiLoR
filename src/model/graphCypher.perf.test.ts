import { describe, it, expect } from 'vitest'
import type { Graph, GraphEdge, GraphEdgeType, GraphNode } from './graph'
import { indexGraph } from './graphQuery'
import {
  MAX_ROWS,
  cypherHost,
  parseCypher,
  runCypher,
  type CypherOutput,
  type CypherReply,
} from './graphCypher'

const node = (id: string, type: GraphNode['type'], label: string, extra: Partial<GraphNode> = {}): GraphNode => ({
  id,
  type,
  label,
  values: {},
  ...extra,
})

/** Synthetic SLR-like graph: one in five nodes is a paper with twenty relationships. */
function bigGraph(n: number, perPaper: number): Graph {
  let seed = 7
  const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
  const others = ['Author', 'Venue', 'Keyword', 'Answer'] as const
  const types: GraphEdgeType[] = ['authoredBy', 'authoredBy', 'hasKeyword', 'cites', 'hasAnswer']
  const nodes = Array.from({ length: n }, (_, i) =>
    node(`n${i}`, i % 5 === 0 ? 'Paper' : others[i % 4], `Node number ${i}`, i % 5 === 0 ? { year: 1990 + (i % 35) } : {}),
  )
  const edges: GraphEdge[] = []
  for (let i = 0; i < n; i += 5) {
    for (let e = 0; e < perPaper; e++) {
      const type = types[e % 5]
      const target = type === 'cites' ? Math.floor(rand() * (n / 5)) * 5 : Math.floor(rand() * n)
      edges.push({ source: `n${i}`, target: `n${target}`, type })
    }
  }
  return { nodes, edges }
}

// Budgets are about 10× the times measured on a laptop, so slow CI runners do not fail them.
describe('performance on 150k nodes and 600k relationships', () => {
  const graph = bigGraph(150_000, 20)
  const t0 = performance.now()
  const index = indexGraph(graph)
  const indexMs = performance.now() - t0
  const timed = (q: string) => {
    const t = performance.now()
    const r = runCypher(index, parseCypher(q))
    return { ms: performance.now() - t, r }
  }

  it('has the expected size', () => {
    expect(graph.nodes).toHaveLength(150_000)
    expect(graph.edges).toHaveLength(600_000)
    expect(indexMs).toBeLessThan(20_000)
  })

  // [utest->req~ui-250~1]
  it('copies the graph to the query worker once and answers there', { timeout: 60_000 }, () => {
    let t = performance.now()
    const copy = structuredClone(graph)
    const cloneMs = performance.now() - t
    const replies: CypherReply[] = []
    const host = cypherHost((r) => replies.push(r))
    t = performance.now()
    host({ type: 'graph', graph: copy })
    const hostIndexMs = performance.now() - t
    t = performance.now()
    host({ type: 'query', query: parseCypher('MATCH (a)-[*3]-(b) RETURN count(*)') })
    const workCapMs = performance.now() - t
    console.info('cypher worker (ms)', JSON.stringify({ cloneMs, hostIndexMs, workCapMs }))
    expect((replies[0] as { out: CypherOutput }).out.truncated).toBe(true)
    expect(cloneMs + hostIndexMs).toBeLessThan(20_000)
  })

  it('answers typical queries within budget', { timeout: 60_000 }, () => {
    const results: Record<string, number> = { index: indexMs }
    const cases: [string, string, number][] = [
      ['filter', "MATCH (p:Paper) WHERE p.label STARTS WITH 'Node number 1' AND p.year >= 2000 RETURN count(*)", 1000],
      ['oneHop', "MATCH (p:Paper)-[:authoredBy]->(a:Author) WHERE a.label STARTS WITH 'Node number 47' RETURN p, a", 3000],
      ['twoHopCites', "MATCH (p:Paper {id: 'n0'})-[:cites*1..2]->(q:Paper) RETURN DISTINCT q", 1000],
      ['countByYear', 'MATCH (p:Paper)-[:cites]->(q:Paper) RETURN q.year, count(*)', 5000],
      ['rowCap', 'MATCH (n) RETURN n', 1000],
      ['coAuthors', 'MATCH (a:Author)<-[:authoredBy]-(p)-[:authoredBy]->(b:Author) RETURN count(*)', 3000],
      ['workCap', 'MATCH (a)-[*3]-(b) RETURN count(*)', 5000],
    ]
    for (const [name, q, budget] of cases) {
      let { ms, r } = timed(q)
      for (let i = 0; i < 2 && ms >= budget; i++) ms = Math.min(ms, timed(q).ms)
      results[name] = Math.round(ms * 10) / 10
      results[`${name}Rows`] = r.truncated ? -r.rows.length : r.rows.length
      expect(ms, name).toBeLessThan(budget)
      if (name === 'rowCap') expect(r.rows).toHaveLength(MAX_ROWS)
      if (name === 'workCap') expect(r.truncated).toBe(true)
      if (name === 'oneHop' || name === 'twoHopCites') expect(r.rows.length, name).toBeGreaterThan(0)
    }
    console.info('cypher perf (ms)', JSON.stringify(results))
  })
})
