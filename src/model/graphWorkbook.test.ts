// [utest->req~dat-620~1]
import { describe, it, expect } from 'vitest'
import { resolveSchema, type AnnotationDef } from './schema'
import { normalizeTree } from './annotations'
import type { Paper } from './project'
import { OVERALL, agreementRows, groupTables, sheetName, summarize, toXlsx, type ChartSpec } from './graphWorkbook'

const SCHEMA = resolveSchema([
  { name: 'Relevant', type: 'boolean' },
  { name: 'Method', type: 'string', options: ['Survey', 'Experiment'] },
  { name: 'Tool', max: null, children: [{ name: 'Name', type: 'string' }, { name: 'Kind', type: 'string' }] },
] satisfies AnnotationDef[])

const paper = (o: Partial<Paper>): Paper => ({
  id: 'p1', title: 'One', authors: [], pdf: 'a.pdf', annotations: {}, reviews: {}, aiUsage: [], equal: [], alignment: {},
  marks: [], reviewMarks: {}, finished: false, reviewsFinished: {}, extra: {}, ...o,
})
const tree = (d: object) => normalizeTree(SCHEMA, d as never)

const trees = {
  p1: tree({ Relevant: [{ value: true }], Method: [{ value: 'Survey' }], Tool: [{ children: { Name: [{ value: 'Ant' }] } }, { children: { Name: [{ value: 'Make' }] } }] }),
  p2: tree({ Method: [{ value: 'Survey' }] }),
  p3: tree({}),
}
const project = { schema: SCHEMA, reviewers: 1, screening: null, papers: [paper({ year: 2020 }), paper({ id: 'p2', title: 'Two', year: 2020 }), paper({ id: 'p3', title: 'Three', year: 2021 })] }

describe('summarize', () => {
  it('counts papers per option and per yes, and the papers without an answer', () => {
    expect(summarize(project, trees)).toEqual([
      { path: 'Relevant', counts: [['true', 1], ['(no answer)', 2]] },
      { path: 'Method', counts: [['Survey', 2], ['Experiment', 0], ['(no answer)', 1]] },
    ])
  })
})

describe('groupTables', () => {
  it('writes one table per repeatable group with a row per instance and numbered columns', () => {
    expect(groupTables(project, trees)).toEqual([
      {
        name: 'Tool',
        table: [
          ['paper', 'title', '#', 'Name', 'Kind'],
          ['p1', 'One', '1', 'Ant', ''],
          ['p1', 'One', '2', 'Make', ''],
        ],
      },
    ])
  })
})

describe('agreementRows', () => {
  it('is empty with one reviewer', () => {
    expect(agreementRows(project)).toEqual([])
  })

  it('lists each field with its unit count for two reviewers', () => {
    const two = { ...project, reviewers: 2, papers: [paper({ reviews: { '1': tree({ Method: [{ value: 'Survey' }] }), '2': tree({ Method: [{ value: 'Experiment' }] }) } })] }
    const row = agreementRows(two).find((r) => r.field === 'Method')!
    expect(row.field).toBe('Method')
    expect(row.n).toBe(1)
  })

  it('starts with an overall row over all fields', () => {
    const two = { ...project, reviewers: 2, papers: [paper({ reviews: { '1': tree({ Method: [{ value: 'Survey' }] }), '2': tree({ Method: [{ value: 'Experiment' }] }) } })] }
    const rows = agreementRows(two)
    expect(rows[0].field).toBe(OVERALL)
    expect(rows[0].n).toBeGreaterThanOrEqual(rows.find((r) => r.field === 'Method')!.n)
  })
})

describe('sheetName', () => {
  it('removes characters Excel rejects, cuts to 31 characters and keeps names unique', () => {
    const used = new Set<string>()
    expect(sheetName('A/B:C', used)).toBe('A_B_C')
    expect(sheetName('a_b_c', used)).toBe('a_b_c 2')
    expect(sheetName('x'.repeat(40), used)).toHaveLength(31)
  })
})

describe('toXlsx', () => {
  it('writes Answers, Summary, Charts and one sheet per group, with a chart image per summary field', async () => {
    const specs: ChartSpec[] = []
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const bytes = await toXlsx(project, trees, async (s) => { specs.push(s); return { png, width: 960, height: 200 } })
    expect(specs.map((s) => s.title)).toEqual(['Relevant', 'Method', 'Papers per year'])
    const { Workbook } = await import('exceljs')
    const book = new Workbook()
    await book.xlsx.load(bytes.buffer as ArrayBuffer)
    expect(book.worksheets.map((w) => w.name)).toEqual(['Answers', 'Summary', 'Charts', 'Tool'])
    expect(book.getWorksheet('Summary')!.getImages()).toHaveLength(2)
    expect(book.getWorksheet('Answers')!.getRow(1).getCell(1).value).toBe('id')
  })

  it('puts the agreement chart on the Agreement sheet', async () => {
    const specs: ChartSpec[] = []
    const two = { ...project, reviewers: 2, papers: [paper({ reviews: { '1': tree({ Method: [{ value: 'Survey' }] }), '2': tree({ Method: [{ value: 'Experiment' }] }) } })] }
    const bytes = await toXlsx(two, trees, async (s) => { specs.push(s); return { png: new Uint8Array([1]), width: 960, height: 200 } })
    const { Workbook } = await import('exceljs')
    const book = new Workbook()
    await book.xlsx.load(bytes.buffer as ArrayBuffer)
    expect(book.getWorksheet('Agreement')).toBeDefined()
    expect(specs.some((s) => s.title.startsWith('Agreement'))).toBe(true)
    expect(book.getWorksheet('Charts')).toBeUndefined()
  })

  it('writes a text cell that starts with "=" as text', async () => {
    const bytes = await toXlsx({ ...project, papers: [paper({ title: '=1+1' })] }, {}, async () => null)
    const { Workbook } = await import('exceljs')
    const book = new Workbook()
    await book.xlsx.load(bytes.buffer as ArrayBuffer)
    expect(book.getWorksheet('Answers')!.getRow(2).getCell(2).value).toBe('=1+1')
  })

  it('skips the images when no chart can be drawn', async () => {
    const bytes = await toXlsx(project, trees, async () => null)
    const { Workbook } = await import('exceljs')
    const book = new Workbook()
    await book.xlsx.load(bytes.buffer as ArrayBuffer)
    expect(book.getWorksheet('Summary')!.getImages()).toHaveLength(0)
  })
})
