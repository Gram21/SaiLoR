// [impl->req~dat-520~1]
import { useEffect, useState } from 'react'
import { useStore } from '../state/store'
import { defaultGraphSeat } from '../model/graph'
import { useT } from '../i18n'
import '../styles/ai.css'
import { Modal } from './Modal'
import { GraphSeatSelect } from './GraphSeatSelect'
import { GRAPH_FORMATS, TABLE_FORMATS, exportGraphFormat, type ExportFormat, type ExportMessage } from './graphExport'

const hints: Partial<Record<ExportFormat, ('exportGraph.csvHint' | 'exportGraph.tableHint' | 'exportGraph.xlsxHint')[]>> = {
  csv: ['exportGraph.csvHint'],
  tablecsv: ['exportGraph.tableHint'],
  xlsx: ['exportGraph.tableHint', 'exportGraph.xlsxHint'],
}

export function ExportGraphDialog({ onClose }: { onClose: () => void }) {
  const project = useStore((s) => s.project)
  const t = useT()
  const [format, setFormat] = useState<ExportFormat>('jsonld')
  const [seat, setSeat] = useState(() => (project ? defaultGraphSeat(project) : '1'))
  const [busy, setBusy] = useState(false)
  const [messages, setMessages] = useState<ExportMessage[]>([])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  if (!project) return null

  const runExport = async () => {
    setBusy(true)
    setMessages([])
    const done = await exportGraphFormat(project, seat, format, t)
    setMessages(done)
    setBusy(false)
  }

  return (
    <Modal onClose={onClose} aria-label={t('exportGraph.title')}>
      <div className="modal-head">
        <strong>{t('exportGraph.title')}</strong>
        <button type="button" className="icon-btn" title={t('common.close')} onClick={onClose} aria-label={t('common.close')}>
          ×
        </button>
      </div>
      <div className="modal-body">
        {(
          [
            ['exportGraph.group.graph', GRAPH_FORMATS],
            ['exportGraph.group.table', TABLE_FORMATS],
          ] as const
        ).map(([legend, formats]) => (
          <fieldset key={legend}>
            <legend>{t(legend)}</legend>
            {formats.map((f) => (
              <label key={f}>
                <input type="radio" name="export-graph-format" checked={format === f} onChange={() => setFormat(f)} disabled={busy} />
                <span>{t(`exportGraph.${f}` as const)}</span>
              </label>
            ))}
            {formats.some((f) => f === format) && hints[format]?.map((h) => <p key={h}>{t(h)}</p>)}
          </fieldset>
        ))}
        <GraphSeatSelect project={project} value={seat} onChange={setSeat} disabled={busy} />
        {messages.map((m, i) => (
          <p key={i} className={m.ok ? undefined : 'ai-error'}>
            {m.text}
          </p>
        ))}
        <div className="screening-import-actions">
          <button type="button" disabled={busy} onClick={onClose}>
            {t('common.close')}
          </button>
          <button type="button" className="primary" disabled={busy} onClick={() => void runExport()}>
            {busy ? t('exportGraph.exporting') : t('exportGraph.export')}
          </button>
        </div>
      </div>
    </Modal>
  )
}
