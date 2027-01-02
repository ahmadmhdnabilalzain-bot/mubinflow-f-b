import type { Fils } from '@mubinflow/core'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { cx } from '@/shared/lib/cx'

/** How far a table is from its minimum spend, as words and a bar. */
export function SpendBar({ spent, minimum }: { spent: Fils; minimum: Fils }) {
  const t = useT('nightlife')
  const format = useFormat()
  const left = Math.max(0, minimum - spent)
  const share = minimum > 0 ? Math.min(100, Math.round((spent * 100) / minimum)) : 100
  return (
    <div>
      <div className="flex flex-wrap justify-between gap-x-3">
        <span className="text-sm text-ink-soft">
          {t('vip.spent', { spent: format.money(spent), minimum: format.money(minimum) })}
        </span>
        <span className={cx('font-semibold num', left === 0 ? 'text-brand-strong' : 'text-warn')}>
          {left === 0 ? t('vip.reached') : t('vip.remaining', { amount: format.money(left) })}
        </span>
      </div>
      <meter aria-label={t('meter.title')} className="h-3 w-full" min={0} max={100} value={share} />
    </div>
  )
}
