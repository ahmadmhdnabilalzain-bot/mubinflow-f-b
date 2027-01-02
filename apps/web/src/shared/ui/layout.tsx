import type { ReactNode } from 'react'
import { cx } from '../lib/cx.ts'
import { HelpButton } from './help.tsx'

export function PageHeader({
  title,
  intro,
  actions,
}: {
  title: string
  intro?: string
  actions?: ReactNode
}) {
  return (
    <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div className="max-w-2xl">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {intro && <p className="mt-1 text-ink-soft">{intro}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        {actions}
        <HelpButton />
      </div>
    </header>
  )
}

export function Card({
  title,
  actions,
  children,
  className,
}: {
  title?: string
  actions?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={cx('rounded-card border border-line bg-surface', className)}>
      {(title || actions) && (
        <header className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <h2 className="font-semibold">{title}</h2>
          {actions}
        </header>
      )}
      <div className="p-5">{children}</div>
    </section>
  )
}

const TONES = {
  neutral: 'bg-sunken text-ink-soft',
  good: 'bg-brand-soft text-brand-strong',
  warn: 'bg-warn-soft text-warn',
  danger: 'bg-danger-soft text-danger',
  info: 'bg-info-soft text-info',
} as const

export function Badge({ tone = 'neutral', children }: { tone?: keyof typeof TONES; children: ReactNode }) {
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[0.8125rem] font-medium whitespace-nowrap',
        TONES[tone],
      )}
    >
      {children}
    </span>
  )
}

/** One headline number. */
export function Stat({
  label,
  value,
  note,
  tone,
}: {
  label: string
  value: ReactNode
  note?: ReactNode
  tone?: 'good' | 'danger'
}) {
  return (
    <div className="rounded-card border border-line bg-surface p-5">
      <p className="text-sm text-ink-soft">{label}</p>
      <p className={cx('mt-1 text-2xl font-semibold num', tone === 'danger' && 'text-danger')}>{value}</p>
      {note && <p className="mt-1 text-sm text-ink-soft">{note}</p>}
    </div>
  )
}

/**
 * The part of a full-screen working screen that scrolls. It is the screen's main landmark, which a screen reader can
 * jump to, and it takes the focus so that a keyboard can scroll it when nothing inside does, as with large text.
 */
export function ScreenBody({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a region that scrolls has to be reachable by keyboard
    <main tabIndex={0} className={`min-h-0 flex-1 overflow-y-auto ${className}`}>
      {children}
    </main>
  )
}
