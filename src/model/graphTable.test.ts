// [utest->req~dat-600~1]
import { describe, it, expect } from 'vitest'
import { resolveSchema, type AnnotationDef } from './schema'
import type { Paper } from './project'
import { toTable, toTableCsv } from './graphTable'

const SCHEMA = resolveSchema([
  { name: 'Relevant', type: 'boolean' },
  { name: 'Method', type: 'string', options: ['Survey', 'Experiment'] },
  { name: 'Note', type: 'string', visibleIf: 'Relevant' },
  { name: 'Tool', max: null, children: [{ name: 'Name', type: 'string' }] },
] satisfies AnnotationDef[])

const paper = (o: Partial<Paper>): Paper => ({
  id: 'p1', title: 'One', authors: [], pdf: 'a.pdf', annotations: {}, reviews: {}, aiUsage: [], equal: [], alignment: {},
  marks: [], reviewMarks: {}, finished: false, reviewsFinished: {}, extra: {}, ...o,
})

const trees = {
  p1: {
    Relevant: [{ value: false }],
    Method: [{ value: 'Survey' }],
    Note: [{ value: 'hidden' }],
    Tool: [{ children: { Name: [{ value: 'Ant' }] } }, { children: { Name: [{ value: 'Make' }] } }],
  },
}

describe('toTable', () => {
  const project = { schema: SCHEMA, papers: [paper({ authors: ['A', 'B'], year: 2020, venue: 'ICSE', doi: '10.1/x' }), paper({ id: 'p2', title: 'Two' })] }

  it('writes one row per paper, the authors in one cell and numbered columns for repeated values', () => {
    const [head, row, empty] = toTable(project, trees)
    expect(head).toEqual(['id', 'title', 'authors', 'year', 'venue', 'doi', 'Relevant', 'Method', 'Note', 'Tool > Name 1', 'Tool > Name 2'])
    expect(row).toEqual(['p1', 'One', 'A; B', '2020', 'ICSE', '10.1/x', '', 'Survey', '', 'Ant', 'Make'])
    expect(empty).toEqual(['p2', 'Two', '', '', '', '', '', '', '', '', ''])
  })

  it('guards a formula in a CSV cell', () => {
    const table = toTable({ schema: SCHEMA, papers: [paper({ title: '=SUM(1)' })] }, {})
    expect(toTableCsv(table).split('\r\n')[1]).toContain('"\'=SUM(1)"')
  })
})
