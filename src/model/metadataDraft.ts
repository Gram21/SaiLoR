import { METADATA_FIELDS, type MetadataField, type MetadataValues } from './metadata'
import { parseYear } from './year'

export type Draft = Record<MetadataField, string>

export function toDraft(v: MetadataValues): Draft {
  return {
    title: v.title ?? '',
    authors: (v.authors ?? []).join(', '),
    year: v.year === undefined ? '' : String(v.year),
    doi: v.doi ?? '',
  }
}

export function badYear(draft: Draft): boolean {
  return draft.year.trim() !== '' && parseYear(draft.year.trim()) === undefined
}

export function diffDraft(draft: Draft, base: Draft): MetadataValues {
  const out: Record<string, unknown> = {}
  for (const f of METADATA_FIELDS) {
    if (draft[f] === base[f]) continue
    const text = draft[f].trim()
    if (f === 'authors') out[f] = text.split(',').map((a) => a.trim()).filter(Boolean)
    else if (f === 'year') out[f] = parseYear(text)
    else out[f] = text || undefined
  }
  return out as MetadataValues
}
