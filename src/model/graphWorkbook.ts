// [impl->req~dat-620~1]
import type { Project } from './project'
import type { ResolvedDef } from './schema'
import { isField, isRepeatable } from './schema'
import type { AnnotationValueTree } from './annotations'
import { agreementInput } from '../consolidate/agreement'
import {
  cohenKappa,
  cohenKappaApplicable,
  fleissKappa,
  fleissKappaApplicable,
  krippendorffAlpha,
  krippendorffAlphaApplicable,
  type MetricInput,
} from '../consolidate/metrics'
import { TABLE_PATH_SEPARATOR, collect, fieldPaths, numbered, toTable } from './graphTable'

type Trees = Record<string, AnnotationValueTree | undefined>
type WorkbookProject = Pick<Project, 'schema' | 'papers' | 'reviewers'>

export interface ChartSpec {
  title: string
  labels: string[]
  values: number[]
}
export interface ChartImage {
  png: Uint8Array
  /** Size of the drawing in CSS pixels, before the scale for the sheet. */
  width: number
  height: number
}
/** Draws a bar chart as PNG, or returns null where no drawing is possible. */
export type ChartRenderer = (spec: ChartSpec) => Promise<ChartImage | null>

export const NO_ANSWER = '(no answer)'
const GROUP_SEPARATOR = ' > '

export interface FieldSummary {
  path: string
  counts: [string, number][]
}

/** For each field with a fixed set of values (options or yes/no): the number of papers per value. A paper with several values counts once for each. */
export function summarize(project: Pick<WorkbookProject, 'schema' | 'papers'>, trees: Trees): FieldSummary[] {
  const maps = project.papers.map((p) => {
    const tree = trees[p.id] ?? {}
    const answers = new Map<string, string[]>()
    collect(project.schema, tree, [], {}, tree, answers)
    return answers
  })
  const out: FieldSummary[] = []
  const walk = (defs: ResolvedDef[], prefix: string[]) => {
    for (const def of defs) {
      const here = [...prefix, def.name]
      const values = def.options ?? (def.type === 'boolean' ? ['true'] : undefined)
      if (isField(def) && values) {
        const key = here.join(TABLE_PATH_SEPARATOR)
        const counts = new Map<string, number>(values.map((v) => [v, 0]))
        let none = 0
        for (const m of maps) {
          const seen = new Set(m.get(key) ?? [])
          if (seen.size === 0) none++
          for (const v of seen) counts.set(v, (counts.get(v) ?? 0) + 1)
        }
        out.push({ path: key, counts: [...counts, [NO_ANSWER, none]] })
      }
      walk(def.children, here)
    }
  }
  walk(project.schema, [])
  return out
}

export interface GroupSheet {
  name: string
  table: string[][]
}

function instancesOf(defs: ResolvedDef[], tree: AnnotationValueTree, path: string[], out: { path: string[]; def: ResolvedDef; children: AnnotationValueTree }[]) {
  for (const def of defs) {
    const here = [...path, def.name]
    const raw = tree[def.name]
    for (const inst of Array.isArray(raw) ? raw : []) {
      if (!inst || typeof inst !== 'object') continue
      const children = inst.children && typeof inst.children === 'object' ? inst.children : {}
      if (isRepeatable(def) && def.children.length > 0) out.push({ path: here, def, children })
      instancesOf(def.children, children, here, out)
    }
  }
}

/** One table per repeatable group: a row per instance, with the paper id, the paper title, the instance number and one column per field below the group. */
export function groupTables(project: Pick<WorkbookProject, 'schema' | 'papers'>, trees: Trees): GroupSheet[] {
  const byGroup = new Map<string, { def: ResolvedDef; rows: { paper: string; title: string; map: Map<string, string[]> }[] }>()
  for (const p of project.papers) {
    const found: Parameters<typeof instancesOf>[3] = []
    instancesOf(project.schema, trees[p.id] ?? {}, [], found)
    for (const { path, def, children } of found) {
      const key = path.join(GROUP_SEPARATOR)
      const map = new Map<string, string[]>()
      collect(def.children, children, [], {}, children, map)
      if (map.size === 0) continue
      const group = byGroup.get(key) ?? { def, rows: [] }
      group.rows.push({ paper: p.id, title: p.title, map })
      byGroup.set(key, group)
    }
  }
  return [...byGroup].map(([name, { def, rows }]) => {
    const cols = numbered(fieldPaths(def.children), rows.map((r) => r.map))
    const count = new Map<string, number>()
    const body = rows.map((r) => {
      const n = (count.get(r.paper) ?? 0) + 1
      count.set(r.paper, n)
      return [r.paper, r.title, String(n), ...cols.cells(r.map)]
    })
    return { name, table: [['paper', 'title', '#', ...cols.head], ...body] }
  })
}

export const OVERALL = 'Overall (all fields pooled)'

export interface AgreementRow {
  field: string
  n: number
  cohen: number | null
  fleiss: number | null
  krippendorff: number | null
}

const value = (usable: boolean, input: MetricInput, f: (i: MetricInput) => { value: number | null }) => (usable ? f(input).value : null)

/** Per-field agreement, or an empty list for a project with one reviewer. */
export function agreementRows(project: WorkbookProject): AgreementRow[] {
  if (project.reviewers < 2) return []
  const built = agreementInput(project as Project)
  const row = (field: string, n: number, input: MetricInput): AgreementRow => ({
    field,
    n,
    cohen: value(cohenKappaApplicable(input).usable, input, cohenKappa),
    fleiss: value(fleissKappaApplicable(input).usable, input, fleissKappa),
    krippendorff: value(krippendorffAlphaApplicable(input).usable, input, krippendorffAlpha),
  })
  return [row(OVERALL, built.unitCount, built.input), ...built.perField.map((f) => row(f.label, f.unitCount, f.input))]
}

/** A sheet name Excel accepts: at most 31 characters, none of `[]:*?/\`, and not used before. */
export function sheetName(raw: string, used: Set<string>): string {
  const base = raw.replace(/[[\]:*?/\\]/g, '_').slice(0, 31) || 'Sheet'
  let name = base
  for (let i = 2; used.has(name.toLowerCase()); i++) name = `${base.slice(0, 31 - String(i).length - 1)} ${i}`
  used.add(name.toLowerCase())
  return name
}

const IMAGE_SCALE = 0.55
const ROW_PX = 20

/** An Excel workbook. Sheets: Answers, Summary (numbers and a chart image per field), Agreement (more than one reviewer), Charts, then one sheet per repeatable group. Cells are text or numbers, so a spreadsheet never runs a value as a formula. */
export async function toXlsx(project: WorkbookProject, trees: Trees, chart: ChartRenderer): Promise<Uint8Array> {
  const { Workbook } = await import('exceljs')
  const book = new Workbook()
  const used = new Set<string>()
  const addTable = (name: string, table: (string | number | null)[][], color?: string) => {
    const sheet = book.addWorksheet(sheetName(name, used), color ? { properties: { tabColor: { argb: color } } } : undefined)
    sheet.addRows(table)
    sheet.getRow(1).font = { bold: true }
    sheet.views = [{ state: 'frozen', ySplit: 1 }]
    return sheet
  }
  /** Places the chart at the row and returns the number of rows it covers. */
  const addImage = async (sheet: ReturnType<typeof addTable>, spec: ChartSpec, row: number, col: number) => {
    const img = await chart(spec)
    if (!img) return 0
    const ext = { width: Math.round(img.width * IMAGE_SCALE), height: Math.round(img.height * IMAGE_SCALE) }
    const id = book.addImage({ buffer: img.png as never, extension: 'png' })
    sheet.addImage(id, { tl: { col, row }, ext })
    return Math.ceil(ext.height / ROW_PX) + 1
  }

  addTable('Answers', toTable(project, trees))

  const summary = summarize(project, trees)
  if (summary.length > 0) {
    const sheet = addTable('Summary', [['field', 'value', 'papers']])
    for (const f of summary) {
      const start = sheet.rowCount
      for (const [v, n] of f.counts) sheet.addRow([f.path, v, n])
      const rows = await addImage(sheet, { title: f.path, labels: f.counts.map(([v]) => v), values: f.counts.map(([, n]) => n) }, start, 4)
      for (let i = sheet.rowCount - start; i < rows; i++) sheet.addRow([])
    }
    sheet.getColumn(1).width = 30
    sheet.getColumn(2).width = 24
  }

  const agreement = agreementRows(project)
  if (agreement.length > 0) {
    const sheet = addTable('Agreement', [['field', 'n', "Cohen's kappa", "Fleiss' kappa", "Krippendorff's alpha"]])
    for (const a of agreement) sheet.addRow([a.field, a.n, a.cohen, a.fleiss, a.krippendorff])
    sheet.getColumn(1).width = 36
  }

  const years = new Map<number, number>()
  for (const p of project.papers) if (p.year !== undefined) years.set(p.year, (years.get(p.year) ?? 0) + 1)
  const charts: ChartSpec[] = []
  if (years.size > 0) {
    const sorted = [...years].sort((a, b) => a[0] - b[0])
    charts.push({ title: 'Papers per year', labels: sorted.map(([y]) => String(y)), values: sorted.map(([, n]) => n) })
  }
  const best = (a: AgreementRow) => a.krippendorff ?? a.fleiss ?? a.cohen
  const rated = agreement.filter((a) => best(a) !== null)
  if (rated.length > 0) {
    charts.push({ title: 'Agreement (Krippendorff alpha, else Fleiss or Cohen kappa)', labels: rated.map((a) => a.field), values: rated.map((a) => Math.round(best(a)! * 1000) / 1000) })
  }
  if (charts.length > 0) {
    const sheet = book.addWorksheet(sheetName('Charts', used))
    let row = 0
    for (const spec of charts) row += await addImage(sheet, spec, row, 0)
  }

  for (const g of groupTables(project, trees)) addTable(g.name, g.table, 'FF8EA9DB')
  return new Uint8Array(await book.xlsx.writeBuffer())
}
