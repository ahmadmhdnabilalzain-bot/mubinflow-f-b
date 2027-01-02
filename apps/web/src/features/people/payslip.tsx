import type { PayItem, Payslip } from '@mubinflow/contracts'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { useDuration, useMonthName } from './common.tsx'

export function PayslipSheet({ slip }: { slip: Payslip }) {
  const t = useT('people')
  const localName = useLocalName()
  const format = useFormat()
  const duration = useDuration()
  const monthName = useMonthName()
  const rows = (items: PayItem[]) =>
    items.map((i) => (
      <div key={`${i.kind}${i.note ?? ''}${i.amountFils}`} className="flex justify-between gap-4 py-1.5">
        <dt>
          {t(`item.${i.kind}`)}
          <span className="block text-sm text-ink-soft">
            {[
              i.days !== undefined && t('slip.days', { count: i.days }),
              i.minutes !== undefined && duration(i.minutes),
              i.note,
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </dt>
        <dd className="num">{format.amount(i.amountFils)}</dd>
      </div>
    ))
  const total = (label: string, fils: number) => (
    <div className="flex justify-between gap-4 border-t border-line py-2 font-semibold">
      <dt>{label}</dt>
      <dd className="num">{format.amount(fils)}</dd>
    </div>
  )
  return (
    <article className="grid gap-5">
      <header>
        <p className="text-ink-soft">{slip.companyName}</p>
        <h1 className="text-2xl font-semibold">{t('slip.title', { month: monthName(slip.month) })}</h1>
        <p className="mt-2 text-lg font-medium">{localName(slip)}</p>
        <p className="text-ink-soft">{t(`job.${slip.job}`)}</p>
      </header>
      <section>
        <h2 className="mb-1 font-semibold">{t('slip.earnings')}</h2>
        <dl>
          {rows(slip.earnings)}
          {total(t('slip.gross'), slip.grossFils)}
        </dl>
      </section>
      <section>
        <h2 className="mb-1 font-semibold">{t('slip.deductions')}</h2>
        {slip.deductions.length === 0 ? (
          <p className="text-ink-soft">{t('slip.noDeductions')}</p>
        ) : (
          <dl>
            {rows(slip.deductions)}
            {total(t('slip.total'), slip.deductionsFils)}
          </dl>
        )}
      </section>
      <footer className="rounded-card border border-line p-4">
        <p className="text-sm text-ink-soft">{t('slip.net')}</p>
        <p className="text-3xl font-semibold num">{format.money(slip.netFils)}</p>
        <p className="mt-1 text-sm text-ink-soft">
          {slip.paidOn ? t('slip.paid', { date: format.date(slip.paidOn) }) : t('slip.unpaid')}
        </p>
      </footer>
    </article>
  )
}
