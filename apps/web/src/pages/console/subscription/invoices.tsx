import { type Charge, subscriptionApi } from '@mubinflow/contracts'
import { Link } from 'react-router'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Badge, EmptyState, QueryView, Table } from '@/shared/ui'

export function Invoices() {
  const t = useT('operator')
  const format = useFormat()
  const query = useApi(subscriptionApi.subscription, { live: ['operator'] })
  const state = (c: Charge) =>
    c.cancelled ? (
      <Badge>{t('invoice.cancelled')}</Badge>
    ) : c.paidOn ? (
      <Badge tone="good">{t('invoice.paid')}</Badge>
    ) : (
      <Badge tone="warn">{t('invoice.due', { date: format.date(c.dueOn) })}</Badge>
    )
  return (
    <QueryView query={query}>
      {({ charges }) =>
        charges.length === 0 ? (
          <EmptyState title={t('invoice.none')} body={t('invoice.none_body')} />
        ) : (
          <>
            <p className="mb-3 text-ink-soft">{t('invoice.how_to_pay')}</p>
            <Table
              caption={t('subscription.tab_invoices')}
              rows={charges}
              rowKey={(c) => c.id}
              columns={[
                {
                  key: 'number',
                  header: t('invoice.number'),
                  cell: (c) => (
                    <Link
                      to={`/print/subscription-invoice/${c.id}`}
                      target="_blank"
                      className="font-medium text-brand underline underline-offset-4"
                    >
                      <bdi dir="ltr" className="whitespace-nowrap">
                        {c.invoiceNumber}
                      </bdi>
                    </Link>
                  ),
                },
                {
                  key: 'period',
                  header: t('invoice.period'),
                  optional: true,
                  cell: (c) => `${format.date(c.periodStart)} – ${format.date(c.periodEnd)}`,
                },
                {
                  key: 'total',
                  header: t('invoice.total'),
                  align: 'end',
                  cell: (c) => format.money(c.totalFils),
                },
                { key: 'state', header: t('invoice.state'), cell: state },
              ]}
            />
          </>
        )
      }
    </QueryView>
  )
}
