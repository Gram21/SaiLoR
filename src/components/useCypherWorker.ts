import { useEffect, useRef, useState } from 'react'
import type { Graph } from '../model/graph'
import {
  CypherError,
  cypherHost,
  type CypherOutput,
  type CypherQuery,
  type CypherReply,
  type CypherRequest,
} from '../model/graphCypher'
import type { GraphQuery } from '../model/graphQuery'

export const CYPHER_TIMEOUT_MS = 20_000

interface CypherWorker {
  post: (m: CypherRequest) => void
  stop: () => void
  /** The graph the worker has indexed. */
  graph?: Graph
}

// [impl->req~ui-250~1]
function startCypherWorker(onReply: (r: CypherReply) => void): CypherWorker {
  // jsdom has no Worker; there the query runs inline with the same code.
  if (typeof Worker === 'undefined') return { post: cypherHost(onReply), stop: () => {} }
  const worker = new Worker(new URL('../model/graphCypher.worker.ts', import.meta.url), { type: 'module' })
  let live = true
  worker.onmessage = (e: MessageEvent<CypherReply>) => {
    if (live) onReply(e.data)
  }
  worker.onerror = (e) => {
    if (live) onReply({ error: e.message })
  }
  return {
    post: (m) => worker.postMessage(m),
    stop: () => {
      live = false
      worker.terminate()
    },
  }
}

/**
 * Manages the Cypher query worker (or inline `cypherHost`), timeout handling,
 * and automatic re-execution when the underlying graph changes.
 */
export function useCypherWorker({
  graph,
  query,
  setQuery,
}: {
  graph: Graph
  query: GraphQuery | CypherQuery
  setQuery: (q: GraphQuery | CypherQuery) => void
}) {
  const [error, setError] = useState<CypherError | null>(null)
  const [pending, setPending] = useState<CypherQuery | null>(null)
  const [cypher, setCypher] = useState<{ graph: Graph; out: CypherOutput } | null>(null)
  const [running, setRunning] = useState(false)
  const cypherWorker = useRef<CypherWorker | null>(null)
  const onReply = useRef<(r: CypherReply) => void>(() => {})

  const result = 'chains' in query && cypher?.graph === graph ? cypher.out : null
  /** The Cypher query to run: a new one, or the shown one again after the graph changed. */
  const job = pending ?? ('chains' in query && !result ? query : null)

  // [impl->req~ui-250~1]
  useEffect(() => {
    if (!job) return
    let live = true
    const end = () => {
      live = false
      clearTimeout(timer)
      onReply.current = () => {}
      setRunning(false)
    }
    const stop = () => {
      cypherWorker.current?.stop()
      cypherWorker.current = null
    }
    const fail = (e: CypherError) => {
      end()
      stop()
      setPending(null)
      setError(e)
    }
    onReply.current = (r) => {
      if ('error' in r) return fail(new CypherError('graphView.cypher.failed', { message: r.error }))
      end()
      setPending(null)
      setQuery(job)
      setCypher({ graph, out: r.out })
      setError(null)
    }
    const timer = setTimeout(
      () => fail(new CypherError('graphView.cypher.timeout', { seconds: CYPHER_TIMEOUT_MS / 1000 })),
      CYPHER_TIMEOUT_MS,
    )
    setRunning(true)
    const w = (cypherWorker.current ??= startCypherWorker((r) => onReply.current(r)))
    if (w.graph !== graph) {
      w.post({ type: 'graph', graph })
      w.graph = graph
    }
    w.post({ type: 'query', query: job })
    return () => {
      if (!live) return
      end()
      stop()
    }
  }, [graph, job, setQuery])

  useEffect(
    () => () => {
      cypherWorker.current?.stop()
      cypherWorker.current = null
    },
    [],
  )

  return { result, running, error, setError, setPending }
}
