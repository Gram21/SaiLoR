// [impl->req~ui-260~1]
// [impl->req~dat-610~1]
import { useRef, useState, type KeyboardEvent } from 'react'
import { useT } from '../i18n'
import { useStore } from '../state/store'
import { defaultGraphSeat } from '../model/graph'
import type { ImageArea, ImageFormat } from './graphImage'
import { GRAPH_FORMATS, TABLE_FORMATS, exportGraphFormat, type ExportFormat } from './graphExport'
import { GraphSeatSelect } from './GraphSeatSelect'

export type SaveResult = { ok: boolean; text: string } | null

const IMAGE_FORMATS: ImageFormat[] = ['svg', 'png']
type Choice = ImageFormat | ExportFormat
const GROUPS = [
  ['graphView.download.group.image', IMAGE_FORMATS],
  ['exportGraph.group.graph', GRAPH_FORMATS],
  ['exportGraph.group.table', TABLE_FORMATS],
] as const
const isTable = (f: Choice) => f === 'tablecsv' || f === 'xlsx'
const isImage = (f: Choice): f is ImageFormat => f === 'svg' || f === 'png'
const AREAS: ImageArea[] = ['visible', 'all']

/** The download button of the graph area: a panel to pick the image, knowledge graph or table format, then save. */
export function GraphDownload({ disabled, onSave }: { disabled: boolean; onSave: (format: ImageFormat, area: ImageArea) => Promise<SaveResult> }) {
  const t = useT()
  const project = useStore((s) => s.project)
  const [open, setOpen] = useState(false)
  const [format, setFormat] = useState<Choice>('svg')
  const [seat, setSeat] = useState(() => (project ? defaultGraphSeat(project) : '1'))
  const [area, setArea] = useState<ImageArea>('visible')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<SaveResult>(null)
  const toggle = useRef<HTMLButtonElement>(null)

  const save = async () => {
    setBusy(true)
    setResult(null)
    try {
      if (isImage(format)) setResult(await onSave(format, area))
      else if (project) {
        const done = await exportGraphFormat(project, seat, format, t)
        setResult(done.length ? { ok: done.every((m) => m.ok), text: done.map((m) => m.text).join(' ') } : null)
      }
    } finally {
      setBusy(false)
    }
  }
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !open) return
    e.stopPropagation()
    setOpen(false)
    toggle.current?.focus()
  }

  return (
    <div className="graph-download" onKeyDown={onKeyDown}>
      <button
        ref={toggle}
        type="button"
        className="graph-download-toggle"
        aria-expanded={open}
        aria-controls="graph-download-panel"
        disabled={disabled}
        title={t('graphView.download.title')}
        onClick={() => setOpen((o) => !o)}
      >
        ⤓ {t('graphView.download')}
      </button>
      {open && (
        <div id="graph-download-panel" className="graph-download-panel" role="group" aria-label={t('graphView.download.title')}>
          {GROUPS.map(([legend, formats]) => (
            <fieldset key={legend}>
              <legend>{t(legend)}</legend>
              {formats.map((f) => (
                <label key={f}>
                  <input type="radio" name="graph-download-format" checked={format === f} disabled={busy} onChange={() => setFormat(f)} />
                  {t(isImage(f) ? (`graphView.download.${f}` as const) : (`exportGraph.${f}` as const))}
                </label>
              ))}
            </fieldset>
          ))}
          {isImage(format) ? (
            <>
              <fieldset>
                <legend>{t('graphView.download.area')}</legend>
                {AREAS.map((a) => (
                  <label key={a}>
                    <input type="radio" name="graph-image-area" checked={area === a} disabled={busy} onChange={() => setArea(a)} />
                    {t(`graphView.download.${a}` as const)}
                  </label>
                ))}
              </fieldset>
              <p className="graph-hint">{t('graphView.download.filter')}</p>
            </>
          ) : (
            <>
              {project && <GraphSeatSelect project={project} value={seat} onChange={setSeat} disabled={busy} />}
              <p className="graph-hint">{t(format === 'csv' ? 'exportGraph.csvHint' : isTable(format) ? 'exportGraph.tableHint' : 'graphView.download.wholeGraph')}</p>
            </>
          )}
          {result && (
            <p className={result.ok ? 'graph-hint' : 'graph-hint graph-error'} role="status">
              {result.text}
            </p>
          )}
          <button type="button" className="primary" disabled={busy} onClick={() => void save()}>
            {busy ? t('exportGraph.exporting') : t('exportGraph.export')}
          </button>
        </div>
      )}
    </div>
  )
}
