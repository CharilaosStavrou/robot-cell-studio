import { useEffect, useState } from 'react'

interface Props {
  label: string
  /** Read out by screen readers. */
  name: string
  value: number
  step?: number
  /** The step while Shift is held. */
  fine?: number
  min?: number
  max?: number
  unit?: string
  digits?: number
  className?: string
  onChange: (value: number) => void
}

/** A number that can be typed or stepped with the arrow keys. */
export function NumberField({ label, name, value, step = 10, fine = 1, min = -1e6, max = 1e6, unit, digits = 1, className = '', onChange }: Props) {
  const shown = String(Number(value.toFixed(digits)))
  const [draft, setDraft] = useState<string | null>(null)
  useEffect(() => setDraft(null), [shown])
  const put = (v: number) => onChange(Math.min(max, Math.max(min, v)))
  const commit = () => {
    const v = draft === null ? NaN : Number(draft.replace(',', '.').replace(/[^\d.+-]/g, ''))
    if (draft !== null && /\d/.test(draft) && Number.isFinite(v)) put(v)
    setDraft(null)
  }
  return (
    <label className={`field ${className}`}>
      <span>{label}</span>
      <input
        inputMode="decimal"
        aria-label={name}
        value={draft ?? shown + (unit ?? '')}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit()
          if (e.key === 'Escape') setDraft(null)
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault()
            put(Number(shown) + (e.shiftKey ? fine : step) * (e.key === 'ArrowUp' ? 1 : -1))
          }
        }}
      />
    </label>
  )
}
