import { type DayReport, type MoneyReport, PAID_BEFORE } from '@mubinflow/contracts'
import { useSession } from '@/entities/session'
import { CameraButton } from '@/features/cameras/camera-button'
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

/** What stops a day's drawers from being the whole story: one not yet closed, or cash counted with another day. */
function DayWarnings({ report }: { report: DayReport }) {
  const t = useT('payments')
  const format = useFormat()
  if (report.openDrawers.length === 0 && report.cashInOtherDaysFils === 0) return null
  return (
    <div role="status" className="grid gap-1 rounded-card bg-warn-soft p-3 text-warn">
      {report.openDrawers.map((d) => (
        <p key={d.drawer}>
          {t('report.still_open', { drawer: d.drawer, name: d.userName, date: format.date(d.businessDay) })}
        </p>
      ))}
      {report.cashInOtherDaysFils !== 0 && (
        <p>{t('report.other_days', { amount: format.money(report.cashInOtherDaysFils) })}</p>
      )}
    </div>
  )
}

/** X report, Z report or a whole trading day: what was taken, given back, and what the drawer should hold. */
export function ReportView({ report }: { report: MoneyReport | DayReport }) {
  const { branch } = useSession()
  const t = useT('payments')
  const format = useFormat()
  const { cash } = report
  const inHand = report.taken.filter(
    (line) => line.method !== 'house_account' && !PAID_BEFORE.includes(line.method),
  )
  const paidBefore = report.taken.filter((line) => PAID_BEFORE.includes(line.method))
  const onAccount = report.taken.filter((line) => line.method === 'house_account')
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
      {'openDrawers' in report && <DayWarnings report={report} />}
      <Part title={t('report.taken')}>
        {lines(inHand)}
        {inHand.length === 0 && <div className="text-ink-soft">{t('report.nothing')}</div>}
      </Part>
      {/* Counted when it was taken: shown so the bills add up, and no money of today twice. */}
      {paidBefore.length > 0 && <Part title={t('report.paid_before')}>{lines(paidBefore)}</Part>}
      {/* Counted when it was taken: shown so the bills add up, and no money of today twice. */}
      {paidBefore.length > 0 && <Part title={t('report.paid_before')}>{lines(paidBefore)}</Part>}
      {/* A bill put on an account, as after a walk-out, is owed: no money came in. */}
      {onAccount.length > 0 && <Part title={t('report.on_account')}>{lines(onAccount)}</Part>}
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
        {cash.aheadFils !== 0 && <Row label={t('report.cash_ahead')} value={format.money(cash.aheadFils)} />}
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
        {cash.stillOpenFils !== 0 && (
          <Row label={t('report.still_open_fils')} value={format.money(cash.stillOpenFils)} />
        )}
        {cash.countedFils !== null && (
          <Row label={t('report.counted')} value={format.money(cash.countedFils)} strong />
        )}
        {cash.differenceFils !== null && (
          <Row label={t('report.difference')} value={format.money(cash.differenceFils)} />
        )}
        {report.differences.map((d) => (
          <Row
            key={`${d.drawer} ${d.name} ${d.differenceFils}`}
            label={[d.drawer, d.name, d.reason].filter(Boolean).join(' · ')}
            value={format.money(d.differenceFils)}
          />
        ))}
        {cash.closingDropFils !== 0 && (
          <Row label={t('report.closing_drop')} value={format.money(cash.closingDropFils)} />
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
                  {m.approvedBy ? ` (${t('report.approved_by', { name: m.approvedBy })})` : ''}
                  {m.reason && ` · ${m.reason}`}
                  {branch && m.kind !== 'float' && m.kind !== 'bank_deposit' && (
                    <span className="ms-2 print:hidden">
                      <CameraButton event={{ about: 'drawer', ref: m.id, at: m.at, branchId: branch.id }} />
                    </span>
                  )}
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
