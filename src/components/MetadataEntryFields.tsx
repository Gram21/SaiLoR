import type { ReactNode } from 'react'
import { METADATA_FIELDS, type MetadataField } from '../model/metadata'
import { badYear, type Draft } from '../model/metadataDraft'
import { useT } from '../i18n'

interface MetadataEntryFieldsProps {
  draft: Draft
  onChange: (next: Draft) => void
  renderHint?: (field: MetadataField) => ReactNode
}

/** Shared editable fields (title, authors, year, DOI) and year validation for metadata dialogs. */
export function MetadataEntryFields({ draft, onChange, renderHint }: MetadataEntryFieldsProps) {
  const t = useT()
  return (
    <>
      {METADATA_FIELDS.map((f) => (
        <div key={f} className="metadata-field">
          <label>
            <span>{t(`metadata.field.${f}`)}</span>
            <input
              type="text"
              value={draft[f]}
              onChange={(ev) => onChange({ ...draft, [f]: ev.target.value })}
            />
          </label>
          {renderHint?.(f)}
        </div>
      ))}
      {badYear(draft) && <p className="ai-error">{t('metadata.badYear')}</p>}
    </>
  )
}
