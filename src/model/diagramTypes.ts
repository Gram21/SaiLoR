export type ChartType = 'bar' | 'stacked' | 'line' | 'pie' | 'heatmap' | 'bubble'
export const CHART_TYPES: ChartType[] = ['bar', 'stacked', 'line', 'pie', 'heatmap', 'bubble']
export type SortOrder = 'count' | 'label'

/** Palettes of colour-blind safe colours (Okabe-Ito first). */
export const PALETTES = {
  okabe: ['#0072b2', '#e69f00', '#009e73', '#cc79a7', '#d55e00', '#56b4e9', '#f0e442', '#000000'],
  tableau: ['#4e79a7', '#f28e2b', '#e15759', '#76b7b2', '#59a14f', '#edc948', '#b07aa1', '#ff9da7', '#9c755f', '#bab0ac'],
  blues: ['#08306b', '#2171b5', '#4292c6', '#6baed6', '#9ecae1', '#c6dbef'],
  greens: ['#00441b', '#238b45', '#41ab5d', '#74c476', '#a1d99b', '#c7e9c0'],
  oranges: ['#7f2704', '#d94801', '#f16913', '#fd8d3c', '#fdae6b', '#fdd0a2'],
  purples: ['#3f007d', '#6a51a3', '#807dba', '#9e9ac8', '#bcbddc', '#dadaeb'],
  greys: ['#000000', '#252525', '#525252', '#737373', '#969696', '#bdbdbd'],
  viridis: ['#440154', '#414487', '#2a788e', '#22a884', '#7ad151', '#fde725'],
  pastel: ['#a6cee3', '#b2df8a', '#fb9a99', '#fdbf6f', '#cab2d6', '#ffff99', '#b3cde3', '#ccebc5'],
  bold: ['#e41a1c', '#377eb8', '#4daf4a', '#984ea3', '#ff7f00', '#a65628', '#f781bf', '#999999'],
} as const
export type PaletteName = keyof typeof PALETTES

export interface DiagramConfig {
  type: ChartType
  /** A dimension id: `@year`, `@venue`, `@author`, `@keyword` or `f:<schema field id>`. */
  x: string
  /** A dimension id that splits each category into series; empty for none. */
  group: string
  title: string
  xLabel: string
  yLabel: string
  palette: PaletteName
  /** Colours by series name, over the palette. */
  colors: Record<string, string>
  legend: boolean
  /** The most characters of a label on the horizontal axis; 0 for the full label. */
  xLabelChars: number
  /** The most characters of a label on the vertical axis; 0 for the full label. */
  yLabelChars: number
  values: boolean
  sort: SortOrder
  /** The most categories and series shown; the rest becomes "Other". */
  limit: number
  /** Count the papers without a value as one category. */
  empty: boolean
  /** Draw bars from the left, for long category names. Bar and stacked bar only. */
  horizontal: boolean
  /** Show each stacked bar as shares of 100 %. */
  percent: boolean
  /** A dimension id; with `filterText`, only the papers that have a matching value are counted. Empty for no filter. */
  filterDim: string
  filterText: string
  width: number
  height: number
}

export const DEFAULT_CONFIG: DiagramConfig = {
  type: 'bar',
  x: '@year',
  group: '',
  title: '',
  xLabel: '',
  yLabel: '',
  palette: 'okabe',
  colors: {},
  legend: true,
  xLabelChars: 0,
  yLabelChars: 0,
  values: true,
  sort: 'label',
  limit: 12,
  empty: false,
  horizontal: false,
  percent: false,
  filterDim: '',
  filterText: '',
  width: 800,
  height: 500,
}

export const BUILTIN_DIMENSIONS = ['@year', '@venue', '@author', '@keyword'] as const
export const OTHER = 'Other'
export const NONE = '(none)'

export interface Dimension {
  id: string
  /** The schema path, shown as is; empty for a built-in dimension. */
  label: string
}

export interface DiagramData {
  /** The categories of `x`, in display order. */
  cats: string[]
  /** The series; one, named "", without a group. */
  series: string[]
  /** Papers per category (row) and series (column). */
  counts: number[][]
  /** The papers counted. */
  papers: number
}
