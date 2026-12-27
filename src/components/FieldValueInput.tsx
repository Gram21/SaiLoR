import type { FieldValue } from '../model/annotations'
import { YEAR_MIN, YEAR_MAX } from '../model/year'
import { AutoGrowTextarea } from './AutoGrowTextarea'
import { ComboBox } from './ComboBox'

interface FieldValueInputProps {
  type?: string
  options?: string[]
  value: FieldValue
  onChange: (value: FieldValue) => void
  ariaLabel?: string
  /** Render free-text values in an auto-growing textarea instead of a single-line input. */
  multiline?: boolean
  /** Optional class applied to numeric/text `<input>` controls. */
  inputClassName?: string
}

/**
 * Type-aware editor control for a single annotation `FieldValue`.
 * Shared by `AiDialog` (AI review edits) and `ConflictResolutionDialog` (merge resolution).
 */
export function FieldValueInput({
  type,
  options,
  value,
  onChange,
  ariaLabel,
  multiline = false,
  inputClassName,
}: FieldValueInputProps) {
  if (type === 'boolean') {
    return (
      <input
        type="checkbox"
        checked={value === true}
        onChange={(e) => onChange(e.target.checked)}
        aria-label={ariaLabel}
      />
    )
  }
  if (type === 'number' || type === 'year') {
    return (
      <input
        className={inputClassName}
        type="number"
        value={typeof value === 'number' ? value : value === null || value === undefined ? '' : String(value)}
        {...(type === 'year' ? { min: YEAR_MIN, max: YEAR_MAX, step: 1 } : {})}
        onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
        aria-label={ariaLabel}
      />
    )
  }
  if (options && options.length > 0) {
    return (
      <ComboBox
        value={typeof value === 'string' ? value : null}
        options={options}
        onChange={(v) => onChange(v)}
        ariaLabel={ariaLabel}
      />
    )
  }
  if (multiline) {
    return (
      <AutoGrowTextarea
        value={typeof value === 'string' ? value : ''}
        onChange={onChange}
        ariaLabel={ariaLabel}
      />
    )
  }
  return (
    <input
      className={inputClassName}
      type="text"
      value={value === null || value === undefined ? '' : String(value)}
      onChange={(e) => onChange(e.target.value)}
      aria-label={ariaLabel}
    />
  )
}
