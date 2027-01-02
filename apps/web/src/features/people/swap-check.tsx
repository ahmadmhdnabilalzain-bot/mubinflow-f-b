import type { SwapCheck } from '@mubinflow/contracts'
import { TriangleAlert } from 'lucide-react'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { useDuration } from './common.tsx'

/** For the manager: what the law and the wage bill would say to a swap. */
export function SwapCheckLines({ check, name }: { check: SwapCheck; name: (staffId: string) => string }) {
  const t = useT('people')
  const format = useFormat()
  const duration = useDuration()
  const facts = [
    check.overtimeMinutes > 0 ? t('swap.overtime', { time: duration(check.overtimeMinutes) }) : null,
    check.restMinutes === null ? null : t('swap.rest', { time: duration(check.restMinutes) }),
    check.costChangeFils === null
      ? null
      : t(check.costChangeFils < 0 ? 'swap.cheaper' : 'swap.dearer', {
          amount: format.money(Math.abs(check.costChangeFils)),
        }),
  ].filter(Boolean)
  return (
    <div className="grid w-full gap-1 text-sm" data-testid="swap-check">
      {check.warnings.map((w) => (
        <p key={`${w.staffId}${w.day}${w.code}`} className="flex items-start gap-2">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden />
          <span>
            <strong>{name(w.staffId)}</strong> · {format.date(w.day)} ·{' '}
            {t(`warn.${w.code}`, { time: duration(w.minutes ?? 0) })}
          </span>
        </p>
      ))}
      <p className="text-ink-soft">
        {[check.needsAccept ? null : t('swap.fine'), ...facts].filter(Boolean).join(' · ')}
      </p>
    </div>
  )
}

/** For the colleague asked to take the shift, in their own language: short, and without anybody's pay. */
export function TakeShiftNote({ check }: { check: SwapCheck }) {
  const t = useT('people')
  const duration = useDuration()
  return (
    <span className="block text-sm">
      {check.needsAccept && <span className="block text-warn">{t('my.swapRule')}</span>}
      {check.overtimeMinutes > 0 && (
        <span className="block">{t('my.swapOver', { time: duration(check.overtimeMinutes) })}</span>
      )}
      {check.restMinutes !== null && (
        <span className="block text-ink-soft">{t('my.swapRest', { time: duration(check.restMinutes) })}</span>
      )}
    </span>
  )
}
