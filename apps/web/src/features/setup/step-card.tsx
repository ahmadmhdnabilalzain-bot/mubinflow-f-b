import type { SetupStep } from '@mubinflow/contracts'
import { Check, ChevronDown } from 'lucide-react'
import type { ReactNode } from 'react'
import { useT } from '@/shared/i18n'
import { cx } from '@/shared/lib/cx'
import { Badge, Button } from '@/shared/ui'

const TONE = { done: 'good', todo: 'warn', skipped: 'neutral', not_needed: 'neutral' } as const

/** One step of the guide: a line that says how far it is, and the few questions under it. */
export function StepCard({
  step,
  number,
  open,
  onToggle,
  onMark,
  children,
}: {
  step: SetupStep
  number: number
  open: boolean
  onToggle: () => void
  onMark: (mark: 'skipped' | 'none') => void
  children: ReactNode
}) {
  const t = useT('setup')
  const id = `step-${step.key}`
  return (
    <li className="rounded-card border border-line bg-surface">
      <h2>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={`${id}-body`}
          id={id}
          onClick={onToggle}
          className="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-start"
        >
          <span
            className={cx(
              'grid size-8 shrink-0 place-items-center rounded-full border text-sm font-semibold num',
              step.state === 'done' ? 'border-brand bg-brand text-on-brand' : 'border-line',
            )}
            aria-hidden
          >
            {step.state === 'done' ? <Check className="size-4" strokeWidth={3} /> : number}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">{t(`step.${step.key}`)}</span>
            {step.count !== null && step.count > 0 && (
              <span className="block text-sm text-ink-soft">
                {t(`count.${step.key}`, { count: step.count })}
              </span>
            )}
          </span>
          <Badge tone={TONE[step.state]}>
            {step.state === 'todo' && step.needed ? t('state.needed') : t(`state.${step.state}`)}
          </Badge>
          <ChevronDown className={cx('size-5 shrink-0', open && 'rotate-180')} aria-hidden />
        </button>
      </h2>
      {open && (
        <section id={`${id}-body`} aria-labelledby={id} className="grid gap-4 border-t border-line p-4">
          <p className="text-ink-soft">{t(`why.${step.key}`)}</p>
          {children}
          {!step.needed && step.state !== 'done' && step.state !== 'not_needed' && (
            <Button
              variant="quiet"
              className="justify-self-start"
              onClick={() => onMark(step.state === 'skipped' ? 'none' : 'skipped')}
            >
              {step.state === 'skipped' ? t('take_up') : t('later')}
            </Button>
          )}
        </section>
      )}
    </li>
  )
}
