import { describe, it, expect, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useStore, useLinkedMarkCount, finishReady, fieldPath } from './store'
import type { PdfMark } from '../model/pdfMarks'
import { assignedSeat, personPapers, seatLocked } from '../model/strict'

const PAPERS = 500
const FIELDS = 100
const MARKS = 200
const UPDATES = 50

function bestOf(runs: number, fn: () => void): number {
  let best = Infinity
  for (let i = 0; i < runs; i++) {
    const start = performance.now()
    fn()
    best = Math.min(best, performance.now() - start)
  }
  return best
}

function projectJson(extraConfig: Record<string, unknown> = {}, paperExtra: (i: number) => object = () => ({})) {
  const schema = Array.from({ length: FIELDS }, (_, i) => ({ name: `F${i}`, type: 'string' }))
  const papers = Array.from({ length: PAPERS }, (_, i) => ({
    id: `p${i}`,
    title: `Paper ${i}`,
    authors: [],
    pdf: `p${i}.pdf`,
    ...paperExtra(i),
  }))
  return JSON.stringify({ version: 1, config: { schema, ...extraConfig }, papers })
}

function marks(): PdfMark[] {
  return Array.from({ length: MARKS }, (_, i) => ({
    id: `m${i}`,
    page: 1 + (i % 20),
    rects: [{ x: 0.1, y: 0.1, width: 0.1, height: 0.01 }],
    color: '#ffe066',
    comment: '',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    kind: 'highlight' as const,
    groupId: i % 10 === 0 ? `g${i}` : undefined,
    linkedFields: [
      { path: fieldPath([], `F${i % FIELDS}`, 0), label: `F${i % FIELDS}` },
      { path: fieldPath([], `F${i % FIELDS}`, 0), label: 'dup' },
    ],
  }))
}

describe('store perf — per-update and per-call costs at realistic scale', () => {
  beforeEach(() => {
    useStore.getState().loadFromText(projectJson(), null, 'perf.json')
    useStore.getState().selectPaper(`p${PAPERS - 1}`)
  })

  it(`${FIELDS} link-badge selectors stay cheap across ${UPDATES} unrelated store updates`, () => {
    const all = marks()
    useStore.setState((s) => ({
      project: {
        ...s.project!,
        papers: s.project!.papers.map((p) => (p.id === `p${PAPERS - 1}` ? { ...p, marks: all } : p)),
      },
    }))
    const { result } = renderHook(() =>
      Array.from({ length: FIELDS }, (_, i) => useLinkedMarkCount([], `F${i}`, 0)),
    )
    expect(result.current[0]).toBe(2)
    expect(result.current[1]).toBe(2)
    expect(result.current.reduce((a, b) => a + b, 0)).toBe(MARKS)

    let flag = false
    const ms = bestOf(3, () => {
      for (let i = 0; i < UPDATES; i++) {
        flag = !flag
        act(() => useStore.setState({ openLinkPopoverField: flag ? 'x' : null }))
      }
    })
    console.log(`[perf] ${FIELDS} useLinkedMarkCount x ${UPDATES} updates (${MARKS} marks): ${ms.toFixed(2)}ms`)
    expect(ms).toBeLessThan(100)
  })
})

describe('strict mode perf', () => {
  const persons = [
    { id: 'ann', name: 'Ann' },
    { id: 'bob', name: 'Bob' },
  ]
  const assignments = Object.fromEntries(
    Array.from({ length: PAPERS }, (_, i) => [
      `p${i}`,
      [
        { person: 'ann', seat: 1 },
        { person: 'bob', seat: 2 },
      ],
    ]),
  )

  it(`open-paper count + finishReady over ${PAPERS} assigned papers`, () => {
    useStore
      .getState()
      .loadFromText(projectJson({ reviewers: 2, strict: true, persons, assignments }), null, 'strict.json')
    const project = useStore.getState().project!
    const count = () => {
      const papers = personPapers(project, 'ann')
      return papers.filter((id) => !seatLocked(project, id, assignedSeat(project, id, 'ann'))).length
    }
    expect(count()).toBe(PAPERS)
    expect(finishReady(project, 'ann')).toBe(false)

    const openMs = bestOf(3, () => count())
    const readyMs = bestOf(3, () => finishReady(project, 'ann'))
    console.log(`[perf] strict open count over ${PAPERS} papers: ${openMs.toFixed(2)}ms`)
    console.log(`[perf] strict finishReady over ${PAPERS} papers: ${readyMs.toFixed(2)}ms`)
    expect(openMs).toBeLessThan(50)
    expect(readyMs).toBeLessThan(2000)
  })
})
