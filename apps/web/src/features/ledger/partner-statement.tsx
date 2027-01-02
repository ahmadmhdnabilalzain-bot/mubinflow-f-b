import type { PartnerMonth, PartnerPayment, PartnerStatement } from '@mubinflow/contracts'
import type { ReactNode } from 'react'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Badge, ExportButton, PrintButton, Stat, Table } from '@/shared/ui'

/** One partner's month: what the business earned, their part, what was paid out and what is still owed. */
export function Statement({
  statement,
  paymentAction,
}: {
  statement: PartnerStatement
  /** What the keeper of the shares may do with a payment. */
  paymentAction?: (payment: PartnerPayment) => ReactNode
}) {
  const t = useT('ledger')
  const format = useFormat()
  const m = statement.thisMonth
  return (
    <section aria-label={t('partners.statement_of', { name: statement.name })} className="grid gap-4">
      <h2 className="text-lg font-semibold">
        <bdi>{statement.name}</bdi> · <bdi>{format.month(statement.month)}</bdi>{' '}
        {statement.soFar && <Badge tone="warn">{t('partners.so_far')}</Badge>}
      </h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label={t('partners.profit')} value={format.money(m.profitFils)} />
        <Stat
          label={t('partners.share_of', { share: format.percent(m.shareBp) })}
          value={format.money(m.shareFils)}
        />
        <Stat label={t('partners.paid_out')} value={format.money(m.paidOutFils)} />
        <Stat
          label={t(m.balanceFils < 0 ? 'partners.ahead' : 'partners.still_owed')}
          value={format.money(Math.abs(m.balanceFils))}
          note={t('partners.before', { amount: format.money(statement.openingFils) })}
        />
      </div>
      {statement.payments.length > 0 && (
        <ul className="grid gap-2">
          {statement.payments.map((p) => (
            <li
              key={p.id}
              className="flex flex-wrap items-center gap-3 rounded-control border border-line p-3"
            >
              <span className="me-auto">
                <bdi>{format.date(p.date)}</bdi> · {t(`partners.kind.${p.kind}`)} ·{' '}
                {t(`partners.money.${p.money}`)}
                {p.note && <> · {p.note}</>}
              </span>
              <span className={p.cancelled ? 'line-through' : 'font-semibold'}>
                {format.money(p.amountFils)}
              </span>
              {p.cancelled ? <Badge>{t('partners.cancelled')}</Badge> : paymentAction?.(p)}
            </li>
          ))}
        </ul>
      )}
      <div className="flex justify-end gap-2 print:hidden">
        <ExportButton<PartnerMonth>
          fileName={`${t('partners.file')} ${statement.name}`}
          rows={statement.history}
          columns={[
            { header: t('partners.month'), value: (r) => r.month },
            { header: t('partners.profit'), kind: 'money', value: (r) => r.profitFils },
            { header: t('partners.share'), kind: 'number', value: (r) => r.shareBp / 100 },
            { header: t('partners.their_part'), kind: 'money', value: (r) => r.shareFils },
            { header: t('partners.paid_out'), kind: 'money', value: (r) => r.paidOutFils },
            { header: t('partners.put_in'), kind: 'money', value: (r) => r.putInFils },
            { header: t('partners.still_owed'), kind: 'money', value: (r) => r.balanceFils },
          ]}
        />
        <PrintButton />
      </div>
      <Table
        caption={t('partners.months')}
        rows={statement.history}
        rowKey={(r) => r.month}
        columns={[
          { key: 'month', header: t('partners.month'), cell: (r) => format.month(r.month) },
          {
            key: 'profit',
            header: t('partners.profit'),
            align: 'end',
            optional: true,
            cell: (r) => format.amount(r.profitFils),
          },
          {
            key: 'part',
            header: t('partners.their_part'),
            align: 'end',
            cell: (r) => format.amount(r.shareFils),
          },
          {
            key: 'paid',
            header: t('partners.paid_out'),
            align: 'end',
            optional: true,
            cell: (r) => format.amount(r.paidOutFils),
          },
          {
            key: 'owed',
            header: t('partners.still_owed'),
            align: 'end',
            cell: (r) => format.amount(r.balanceFils),
          },
        ]}
      />
      <p className="text-sm text-ink-soft">{t('partners.how')}</p>
    </section>
  )
}
