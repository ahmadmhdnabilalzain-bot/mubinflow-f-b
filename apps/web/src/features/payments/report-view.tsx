import type { MoneyReport } from '@mubinflow/contracts'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { cx } from '@/shared/lib/cx'

function Row({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={cx('flex justify-between gap-4', strong && 'font-semibold')}>
      <dt>{label}</dt>
      <dd className="num">{value}</dd>
    </div>
  )
}

function Part({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-1">
      <h3 className="font-semibold">{title}</h3>
      <dl className="grid gap-1">{children}</dl>
    </section>
  )
}

/** X report, Z report or a whole trading day: what was taken, given back, and what the drawer should hold. */
export function ReportView({ report }: { report: MoneyReport }) {
  const t = useT('payments')
  const format = useFormat()
  const { cash } = report
  const lines = (list: MoneyReport['taken']) =>
    list.map((line) => (
      <Row
        key={line.method}
        label={`${t(`method.${line.method}`)} (${format.number(line.count)})`}
        value={format.money(line.amountFils + line.tipFils)}
      />
    ))
  return (
    <div className="grid gap-5">
      <Part title={t('report.taken')}>
        {lines(report.taken)}
        {report.taken.length === 0 && <div className="text-ink-soft">{t('report.nothing')}</div>}
      </Part>
      {report.givenBack.length > 0 && <Part title={t('report.given_back')}>{lines(report.givenBack)}</Part>}
      {report.tips.length > 0 && (
        <Part title={t('report.tips')}>
          {report.tips.map((tip) => (
            <Row
              key={tip.staffId ?? ''}
              label={tip.name ?? t('report.no_name')}
              value={format.money(tip.tipFils)}
            />
          ))}
        </Part>
      )}
      <Part title={t('report.drawer')}>
        <Row label={t('report.float')} value={format.money(cash.floatFils)} />
        <Row label={t('report.cash_sales')} value={format.money(cash.salesFils)} />
        <Row label={t('report.cash_tips')} value={format.money(cash.tipsFils)} />
        <Row label={t('report.cash_refunds')} value={format.money(cash.refundsFils)} />
        <Row label={t('report.pay_in')} value={format.money(cash.payInFils)} />
        <Row label={t('report.pay_out')} value={format.money(cash.payOutFils)} />
        <Row label={t('report.dropped')} value={format.money(cash.droppedFils)} />
        {cash.foreign.map((f) => (
          <Row
            key={f.currency}
            label={t('report.foreign', { currency: f.currency, amount: format.number(f.minor / 100) })}
            value={format.money(-f.fils)}
          />
        ))}
        <Row label={t('report.expected')} value={format.money(cash.expectedFils)} strong />
        {cash.countedFils !== null && (
          <Row label={t('report.counted')} value={format.money(cash.countedFils)} strong />
        )}
        <Row label={t('report.no_sales')} value={format.number(report.noSales)} />
      </Part>
      {report.movements.length > 0 && (
        <section className="grid gap-1">
          <h3 className="font-semibold">{t('report.movements')}</h3>
          <ul className="grid gap-1">
            {report.movements.map((m) => (
              <li key={m.id} className="flex justify-between gap-4">
                <span>
                  {format.time(m.at)} · {t(`drawer.${m.kind}`)} · {m.by}
                  {m.approvedBy ? ` (${t('report.approved_by', { name: m.approvedBy })})` : ''} · {m.reason}
                </span>
                <span className="num">{format.money(m.amountFils)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
