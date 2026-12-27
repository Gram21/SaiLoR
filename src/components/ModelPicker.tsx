import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useT } from '../i18n'
import type { ModelInfo } from '../llm/types'
import { useFloatingMenu } from '../hooks/useFloatingMenu'

// [impl->req~llm-270~1]
interface ModelPickerProps {
  id: string
  value: string
  onChange: (v: string) => void
  models: ModelInfo[]
  loading: boolean
  providerLabel: string
  placeholder?: string
}

/**
 * The model field: a free-text input the reviewer can always type into,
 * dressed up with a searchable dropdown of what `fetchModels` found, and a
 * red "not a model {provider} listed" flag once the field is left with text
 * that doesn't match.
 *
 * Deliberately not `ComboBox` (used elsewhere for enum annotation fields):
 * that component commits only a listed option and silently reverts anything
 * else on blur — right for a closed enum, wrong here. A provider's catalog
 * can be incomplete (a brand-new model, a private fine-tune) or simply not
 * fetched yet (no key entered), and the reviewer must still be able to type a
 * model name straight from the provider's own docs and have it stick.
 */
export function ModelPicker({
  id,
  value,
  onChange,
  models,
  loading,
  providerLabel,
  placeholder,
}: ModelPickerProps) {
  const t = useT()
  const inputRef = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  // Set on the first blur, and never reset: the point is "this field has been
  // left in a state the reviewer should look at", not a live typing check.
  const [touched, setTouched] = useState(false)

  const needle = value.trim().toLowerCase()
  const filtered = needle
    ? models.filter(
        (m) => m.id.toLowerCase().includes(needle) || m.label.toLowerCase().includes(needle),
      )
    : models

  const { highlight, setHighlight, rect, handleKeyDown } = useFloatingMenu({
    anchorRef: inputRef,
    open,
    setOpen,
    itemCount: filtered.length,
    measureDesiredWidth: () => 280,
  })

  const select = (m: ModelInfo) => {
    onChange(m.id)
    setOpen(false)
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    handleKeyDown(e, {
      onOpen: () => setOpen(true),
      onSelect: (index) => select(filtered[index]),
    })
  }

  // Only judged against a catalog we actually have — an empty list means
  // "unknown", never "invalid".
  const invalid =
    touched && models.length > 0 && value.trim() !== '' && !models.some((m) => m.id === value.trim())

  return (
    <div className="model-picker">
      <input
        ref={inputRef}
        id={id}
        className={`model-picker-input${invalid ? ' model-picker-invalid' : ''}`}
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
        value={value}
        placeholder={placeholder}
        title={invalid ? t('llm.picker.notListed', { value: value.trim(), provider: providerLabel }) : undefined}
        autoComplete="off"
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          onChange(e.target.value)
          setOpen(true)
        }}
        onBlur={() => {
          setOpen(false)
          setTouched(true)
        }}
        onKeyDown={onKeyDown}
      />
      {loading && (
        <span className="model-picker-status" aria-live="polite">
          {t('common.loading')}
        </span>
      )}
      {open &&
        rect &&
        models.length > 0 &&
        createPortal(
          <div
            className="combo-menu"
            role="listbox"
            style={{
              left: rect.left,
              width: rect.width,
              maxHeight: rect.maxHeight,
              ...(rect.top !== undefined ? { top: rect.top } : { bottom: rect.bottom }),
            }}
          >
            {filtered.length === 0 ? (
              <div className="combo-empty">{t('llm.picker.noMatches')}</div>
            ) : (
              filtered.slice(0, 200).map((m, i) => (
                <div
                  key={m.id}
                  role="option"
                  aria-selected={m.id === value}
                  className={
                    'combo-option' +
                    (i === highlight ? ' active' : '') +
                    (m.id === value ? ' selected' : '')
                  }
                  onMouseDown={(e) => {
                    e.preventDefault()
                    select(m)
                  }}
                  onMouseEnter={() => setHighlight(i)}
                >
                  {m.label !== m.id ? `${m.label} (${m.id})` : m.id}
                </div>
              ))
            )}
          </div>,
          document.body,
        )}
    </div>
  )
}
