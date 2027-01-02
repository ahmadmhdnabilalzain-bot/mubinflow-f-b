import type { ReactNode } from 'react'
import { cx } from '@/shared/lib/cx'

/** A big toggle for one choice, sized for fingers. */
export function Chip({
  on,
  onClick,
  children,
  disabled,
  tone = 'brand',
}: {
  on: boolean
  onClick: () => void
  children: ReactNode
  disabled?: boolean
  tone?: 'brand' | 'danger'
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      onClick={onClick}
      className={cx(
        'min-h-14 min-w-14 shrink-0 rounded-control border px-4 font-medium select-none disabled:opacity-40',
        on && tone === 'brand' && 'border-brand bg-brand text-on-brand',
        on && tone === 'danger' && 'border-danger bg-danger-soft text-danger',
        !on && 'border-line bg-surface text-ink hover:bg-sunken',
      )}
    >
      {children}
    </button>
  )
}

export function Stepper({
  value,
  onChange,
  min = 1,
  max = 99,
  label,
  less,
  more,
}: {
  value: number
  onChange: (value: number) => void
  min?: number
  max?: number
  label: string
  less: string
  more: string
}) {
  const button =
    'grid size-14 place-items-center rounded-control border border-line bg-surface text-2xl font-semibold disabled:opacity-40'
  return (
    <fieldset className="flex items-center gap-2" aria-label={label}>
      <button
        type="button"
        className={button}
        aria-label={less}
        disabled={value <= min}
        onClick={() => onChange(value - 1)}
      >
        −
      </button>
      <output className="min-w-10 text-center text-xl font-semibold num">{value}</output>
      <button
        type="button"
        className={button}
        aria-label={more}
        disabled={value >= max}
        onClick={() => onChange(value + 1)}
      >
        +
      </button>
    </fieldset>
  )
}
