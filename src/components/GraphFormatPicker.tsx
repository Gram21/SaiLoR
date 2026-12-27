import type { ReactNode } from 'react'
import { useT, type MessageKey } from '../i18n'

export type FormatGroup<T extends string> = readonly [MessageKey, readonly T[]]

interface GraphFormatPickerProps<T extends string> {
  groups: readonly FormatGroup<T>[]
  name: string
  value: T
  disabled?: boolean
  labelFor: (format: T) => string
  onChange: (format: T) => void
  renderGroupFooter?: (formats: readonly T[]) => ReactNode
}

/** Shared radio-group format picker used by `GraphDownload` and `ExportGraphDialog`. */
export function GraphFormatPicker<T extends string>({
  groups,
  name,
  value,
  disabled,
  labelFor,
  onChange,
  renderGroupFooter,
}: GraphFormatPickerProps<T>) {
  const t = useT()
  return (
    <>
      {groups.map(([legend, formats]) => (
        <fieldset key={legend}>
          <legend>{t(legend)}</legend>
          {formats.map((f) => (
            <label key={f}>
              <input
                type="radio"
                name={name}
                checked={value === f}
                disabled={disabled}
                onChange={() => onChange(f)}
              />
              <span>{labelFor(f)}</span>
            </label>
          ))}
          {renderGroupFooter?.(formats)}
        </fieldset>
      ))}
    </>
  )
}
