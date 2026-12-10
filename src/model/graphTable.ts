// [impl->req~dat-600~1]
import type { Project } from './project'
import type { ResolvedDef } from './schema'
import { isField } from './schema'
import type { AnnotationValueTree, FieldValue } from './annotations'
import { isFieldVisible, isRecordedAnswer } from './annotations'
import { csv } from './graph'

export const TABLE_PATH_SEPARATOR = ' > '

type TableProject = Pick<Project, 'schema' | 'papers'>

export function fieldPaths(defs: ResolvedDef[], prefix: string[] = []): string[] {
  return defs.flatMap((def) => {
    const path = [...prefix, def.name]
    return [...(isField(def) ? [path.join(TABLE_PATH_SEPARATOR)] : []), ...fieldPaths(def.children, path)]
  })
}

export function collect(
  defs: ResolvedDef[],
  tree: AnnotationValueTree,
  path: string[],
  ancestors: Record<string, FieldValue>,
  root: AnnotationValueTree,
  out: Map<string, string[]>,
) {
  for (const def of defs) {
    if (!isFieldVisible(def, tree, ancestors, root)) continue
    const here = [...path, def.name]
    const raw = tree[def.name]
    for (const inst of Array.isArray(raw) ? raw : []) {
      if (!inst || typeof inst !== 'object') continue
      if (isField(def) && isRecordedAnswer(inst.value)) {
        const key = here.join(TABLE_PATH_SEPARATOR)
        out.set(key, [...(out.get(key) ?? []), String(inst.value)])
      }
      if (def.children.length > 0) {
        const children = inst.children && typeof inst.children === 'object' ? inst.children : {}
        const next = isField(def) ? { ...ancestors, [def.name]: inst.value ?? null } : ancestors
        collect(def.children, children, here, next, root, out)
      }
    }
  }
}

/** Columns for keys with several values: a key keeps its name if no row has more than one value, else it gets "name 1" … "name n", n being the most values in any row. */
export function numbered(keys: string[], rows: Map<string, string[]>[]) {
  const width = (k: string) => Math.max(1, ...rows.map((r) => r.get(k)?.length ?? 0))
  return {
    head: keys.flatMap((k) => (width(k) === 1 ? [k] : Array.from({ length: width(k) }, (_, i) => `${k} ${i + 1}`))),
    cells: (row: Map<string, string[]>) => keys.flatMap((k) => Array.from({ length: width(k) }, (_, i) => row.get(k)?.[i] ?? '')),
  }
}

/** One header row, then one row per paper. A field or the authors with several values get numbered columns ("Name 1", "Name 2"). */
export function toTable(project: TableProject, trees: Record<string, AnnotationValueTree | undefined>): string[][] {
  const columns = fieldPaths(project.schema)
  const data = project.papers.map((p) => {
    const tree = trees[p.id] ?? {}
    const answers = new Map<string, string[]>()
    collect(project.schema, tree, [], {}, tree, answers)
    answers.set('authors', p.authors)
    return { p, answers }
  })
  const authors = numbered(['authors'], data.map((d) => d.answers))
  const fields = numbered(columns, data.map((d) => d.answers))
  const rows = data.map((d) => [
    d.p.id,
    d.p.title,
    ...authors.cells(d.answers),
    d.p.year === undefined ? '' : String(d.p.year),
    d.p.venue ?? '',
    d.p.doi ?? '',
    ...fields.cells(d.answers),
  ])
  return [['id', 'title', ...authors.head, 'year', 'venue', 'doi', ...fields.head], ...rows]
}

export const toTableCsv = (table: string[][]): string => csv(table)
