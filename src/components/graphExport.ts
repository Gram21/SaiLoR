// [impl->req~dat-520~1]
import type { t as Translator } from '../i18n'
import type { Project } from '../model/project'
import { buildGraph, graphTrees, toCsvEdges, toCsvNodes, toGraphMl, toJsonLd, toTurtle } from '../model/graph'
import { toTable, toTableCsv } from '../model/graphTable'
import { toXlsx } from '../model/graphWorkbook'
import { renderBarChart } from './chartImage'
import { saveExportFile, type ExportResult } from './exportHelpers'

type GraphFormat = 'jsonld' | 'ttl' | 'graphml' | 'csv'
type TableFormat = 'tablecsv' | 'xlsx'
export type ExportFormat = GraphFormat | TableFormat
export type ExportMessage = ExportResult

export const GRAPH_FORMATS: GraphFormat[] = ['jsonld', 'ttl', 'graphml', 'csv']
export const TABLE_FORMATS: TableFormat[] = ['tablecsv', 'xlsx']

const EXTENSION: Record<ExportFormat, string> = { jsonld: 'jsonld', ttl: 'ttl', graphml: 'graphml', csv: 'csv', tablecsv: 'csv', xlsx: 'xlsx' }

type Translate = typeof Translator

async function files(project: Project, seat: string, format: ExportFormat): Promise<[string, string | Uint8Array][]> {
  const trees = graphTrees(project, seat)
  if (format === 'tablecsv') return [['answers.csv', toTableCsv(toTable(project, trees))]]
  if (format === 'xlsx') return [['answers.xlsx', await toXlsx(project, trees, renderBarChart)]]
  const graph = buildGraph(project, trees)
  if (format === 'csv') return [['knowledge-graph-nodes.csv', toCsvNodes(graph)], ['knowledge-graph-edges.csv', toCsvEdges(graph)]]
  return [[`knowledge-graph.${format}`, { jsonld: toJsonLd, ttl: toTurtle, graphml: toGraphMl }[format](graph)]]
}

/** Save the files of `format` one by one through the system save dialog; stops at a cancel or an error. */
export async function exportGraphFormat(project: Project, seat: string, format: ExportFormat, t: Translate): Promise<ExportMessage[]> {
  const done: ExportMessage[] = []
  try {
    for (const [name, content] of await files(project, seat, format)) {
      const res = await saveExportFile(name, EXTENSION[format], content, t)
      if (!res) {
        if (done.length) done.push({ ok: false, text: t('exportGraph.notSaved', { name }) })
        break
      }
      done.push(res)
      if (!res.ok) break
    }
  } catch (err) {
    done.push({ ok: false, text: t('app.export.saveFailed', { error: String(err) }) })
  }
  return done
}
