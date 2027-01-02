import { type ReactNode, useState } from 'react'
import { cx } from '@/shared/lib/cx'

/*
 * One hue for what is being looked at, grey for what it is compared with: the grey never competes. Built from flex
 * boxes, so the chart reads from right to left in Arabic by itself. Every figure is also in a table or a sentence, and
 * is spoken when a column has the keyboard, so nothing is told by colour alone.
 */

export interface ColumnPoint {
  key: string
  /** Under the column. Empty to leave out, where every label would crowd. */
  label: string
  value: number
  /** The same thing a week or a year before. */
  before?: number | null
  /** Said when the column is pointed at, and to screen readers. */
  detail: string
}

const height = (value: number, max: number) => `${max <= 0 ? 0 : Math.max(0, (value / max) * 100)}%`

export function ColumnChart({
  title,
  points,
  legend,
}: {
  title: string
  points: ColumnPoint[]
  legend?: { now: string; before: string }
}) {
  const [active, setActive] = useState<string | null>(null)
  const max = Math.max(1, ...points.flatMap((p) => [p.value, p.before ?? 0]))
  const shown = points.find((p) => p.key === active)
  return (
    <figure className="grid gap-2">
      <figcaption className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="font-medium">{title}</span>
        {legend && (
          <span className="flex gap-4 text-ink-soft">
            <Key className="bg-brand">{legend.now}</Key>
            <Key className="bg-ink-soft/35">{legend.before}</Key>
          </span>
        )}
      </figcaption>
      <p className="min-h-5 text-sm text-ink-soft num" aria-live="polite">
        {shown?.detail ?? ''}
      </p>
      <div className="flex h-36 items-stretch gap-0.5 border-b border-line">
        {points.map((p) => (
          <button
            key={p.key}
            type="button"
            aria-label={p.detail}
            title={p.detail}
            onMouseEnter={() => setActive(p.key)}
            onMouseLeave={() => setActive(null)}
            onFocus={() => setActive(p.key)}
            onBlur={() => setActive(null)}
            onClick={() => setActive(p.key)}
            className={cx(
              'flex min-w-0 flex-1 items-end justify-center gap-0.5 rounded-t-sm',
              active === p.key && 'bg-sunken',
            )}
          >
            {p.before !== undefined && (
              <span
                className="w-full max-w-3 rounded-t-sm bg-ink-soft/35"
                style={{ height: height(p.before ?? 0, max) }}
              />
            )}
            <span className="w-full max-w-5 rounded-t-sm bg-brand" style={{ height: height(p.value, max) }} />
          </button>
        ))}
      </div>
      <div className="flex gap-0.5 text-[0.6875rem] text-ink-soft" aria-hidden>
        {points.map((p) => (
          <span key={p.key} className="min-w-0 flex-1 overflow-visible text-center whitespace-nowrap num">
            {p.label}
          </span>
        ))}
      </div>
    </figure>
  )
}

function Key({ className, children }: { className: string; children: ReactNode }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={cx('size-2.5 rounded-sm', className)} aria-hidden />
      {children}
    </span>
  )
}

/** Ranked rows with a bar under each name: compares better than a pie, at any number of parts. */
export function BarList({
  label,
  rows,
}: {
  label: string
  rows: { key: string; name: string; value: number; text: string }[]
}) {
  const max = Math.max(1, ...rows.map((r) => r.value))
  return (
    <ol className="grid gap-3" aria-label={label}>
      {rows.map((row) => (
        <li key={row.key} className="grid gap-1">
          <span className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 truncate">{row.name}</span>
            <span className="shrink-0 text-sm text-ink-soft num">{row.text}</span>
          </span>
          <span className="h-1.5 rounded-full bg-sunken" aria-hidden>
            <span className="block h-full rounded-full bg-brand" style={{ width: height(row.value, max) }} />
          </span>
        </li>
      ))}
    </ol>
  )
}
