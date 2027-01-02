import { orderingApi, type ResponseOf, SYSTEM_NAME } from '@mubinflow/contracts'
import { Link, useParams } from 'react-router'
import { useDueText, useOptionsText, useQtyText } from '@/entities/order'
import { useApi } from '@/shared/api'
import { useActorName, useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Badge, Card, PageHeader, PrintButton, QueryView, Table } from '@/shared/ui'

type Detail = ResponseOf<typeof orderingApi.historyDetail>

export default function OrderDetailPage() {
  const { id = '' } = useParams()
  const detail = useApi(orderingApi.historyDetail, { params: { id }, live: ['ordering'] })
  return <QueryView query={detail}>{(data) => <Detail data={data} />}</QueryView>
}

function Detail({ data }: { data: Detail }) {
  const t = useT('ordering')
  const localName = useLocalName()
  const actorName = useActorName()
  const format = useFormat()
  const dueText = useDueText()
  const qtyText = useQtyText()
  const optionsText = useOptionsText()
  const { order, payments, log } = data
  const where = order.tableNames.length
    ? t('history.table', { name: order.tableNames.join(' + ') })
    : (order.customerName ?? t(`channel.${order.channel}`))
  return (
    <>
      <PageHeader
        title={t('history.order', { number: order.number })}
        // Isolated, so that a table name and a date keep their own direction inside Arabic.
        intro={[where, format.dateTime(order.openedAt), order.waiterName, order.dueAt && dueText(order.dueAt)]
          .filter(Boolean)
          .map((part) => `\u2068${part}\u2069`)
          .join(' · ')}
        actions={<PrintButton />}
      />
      <p className="mb-4 print:hidden">
        <Link to="/orders" className="font-medium text-brand underline underline-offset-4">
          {t('history.back')}
        </Link>
      </p>
      <div className="grid gap-6">
        <Table
          caption={t('history.items')}
          rows={order.lines}
          rowKey={(l) => l.id}
          columns={[
            {
              key: 'item',
              header: t('history.item'),
              cell: (l) => (
                <>
                  <span className={l.state === 'cancelled' ? 'line-through' : ''}>
                    {qtyText(l)} {localName(l)}
                  </span>
                  {l.options.length > 0 && (
                    <span className="block text-sm text-ink-soft">{optionsText(l.options)}</span>
                  )}
                  {l.note && <span className="block text-sm text-ink-soft">{l.note}</span>}
                  {l.cancel && (
                    <span className="block text-sm text-danger">
                      {t(l.cancel.made ? 'history.cancelled_made' : 'history.cancelled_not_made', {
                        name: l.cancel.by,
                        reason: l.cancel.reason,
                      })}
                    </span>
                  )}
                </>
              ),
            },
            { key: 'by', header: t('history.added_by'), optional: true, cell: (l) => l.addedBy },
            {
              key: 'amount',
              header: t('history.total'),
              align: 'end',
              cell: (l) => format.amount(l.amountFils),
            },
          ]}
        />
        <Card>
          <dl className="grid max-w-sm gap-1">
            <div className="flex justify-between gap-4">
              <dt>{t('bill.discount')}</dt>
              <dd className="num">{format.money(order.totals.discountFils)}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt>{t('bill.vat')}</dt>
              <dd className="num">{format.money(order.totals.vatFils)}</dd>
            </div>
            <div className="flex justify-between gap-4 text-lg font-semibold">
              <dt>{t('bill.total')}</dt>
              <dd className="num">{format.money(order.totals.totalFils)}</dd>
            </div>
          </dl>
          {order.checks.some((c) => c.invoiceNumber) && (
            <p className="mt-2">
              {order.checks
                .filter((c) => c.invoiceNumber)
                .map((c) => (
                  <Badge key={c.id} tone="good">
                    {t('bill.paid', { number: c.invoiceNumber ?? '' })}
                  </Badge>
                ))}
            </p>
          )}
          {payments.length > 0 && (
            <ul className="mt-3 text-sm">
              {payments.map((p) => (
                <li key={`${p.checkId}-${p.at}-${p.amountFils}`} className="flex justify-between gap-4">
                  <span>
                    {t(`method.${p.method}`)} · {format.time(p.at)}
                  </span>
                  <span className="num">{format.money(p.amountFils)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <section aria-labelledby="log-title">
          <h2 id="log-title" className="mb-2 text-lg font-semibold">
            {t('history.log')}
          </h2>
          <ol className="divide-y divide-line rounded-card border border-line bg-surface">
            {log.map((entry) => (
              <li key={entry.id} className="flex flex-wrap justify-between gap-x-4 px-4 py-3">
                <span>
                  <span className="font-medium">{actorName(entry.who ?? SYSTEM_NAME)}</span>{' '}
                  {t(entry.action.replace('ordering.', 'audit.'))}
                  {typeof entry.details.name === 'string' && `: ${entry.details.name}`}
                  {typeof entry.details.reason === 'string' && ` (${entry.details.reason})`}
                  {entry.approvedBy && (
                    <span className="block text-sm text-ink-soft">
                      {t('history.approved_by', { name: entry.approvedBy })}
                    </span>
                  )}
                </span>
                <time dateTime={entry.at} className="text-sm text-ink-soft">
                  {format.time(entry.at)}
                </time>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </>
  )
}
