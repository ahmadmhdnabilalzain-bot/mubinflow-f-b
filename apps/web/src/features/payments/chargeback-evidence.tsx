import { type ChargebackDetail, SYSTEM_NAME } from '@mubinflow/contracts'
import { useOptionsText, useQtyText } from '@/entities/order'
import { FileLinks } from '@/features/compliance/common.tsx'
import { useActorName, useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Card } from '@/shared/ui'

/** What answers a card company: the payment and its slip, the receipt, and what happened to the order. */
export function Evidence({ detail }: { detail: ChargebackDetail }) {
  const t = useT('payments')
  const ordering = useT('ordering')
  const format = useFormat()
  const localName = useLocalName()
  const actorName = useActorName()
  const qtyText = useQtyText()
  const optionsText = useOptionsText()
  const { chargeback: c, invoice, order } = detail
  const row = (label: string, value: string) => (
    <div className="flex justify-between gap-4">
      <dt>{label}</dt>
      <dd className="num">{value}</dd>
    </div>
  )
  return (
    <div className="grid gap-4">
      <Card title={t('chargeback.payment')}>
        <dl className="grid gap-1">
          {row(t('chargeback.amount'), format.money(c.amountFils))}
          {row(t('chargeback.taken_at'), format.dateTime(c.takenAt))}
          {row(t('chargeback.way'), t(`method.${c.method}`))}
          {row(t('chargeback.slip'), c.slip ?? '—')}
          {row(t('chargeback.taken_by'), c.takenBy ?? '—')}
        </dl>
        {c.fileIds.length > 0 && <FileLinks ids={c.fileIds} />}
        {c.note && <p className="mt-2 whitespace-pre-line">{c.note}</p>}
      </Card>
      {invoice && (
        <Card title={t('chargeback.receipt', { number: invoice.number })}>
          <ul className="grid gap-1">
            {invoice.lines.map((line) => (
              <li key={line.lineId} className="flex justify-between gap-4">
                <span>
                  <span className="num">{qtyText(line)}</span> {localName(line)}
                  {line.options.length > 0 && (
                    <span className="block text-sm text-ink-soft">{optionsText(line.options)}</span>
                  )}
                </span>
                <span className="num">{format.amount(line.amountFils)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 flex justify-between font-semibold">
            <span>{t('chargeback.total')}</span>
            <span className="num">{format.money(invoice.totals.totalFils)}</span>
          </p>
          <a className="mt-2 inline-block underline print:hidden" href={`/print/invoice/${invoice.id}`}>
            {t('chargeback.open_invoice')}
          </a>
        </Card>
      )}
      {order && (
        <Card title={t('chargeback.order', { number: order.order.number })}>
          <p className="text-ink-soft">
            {[order.order.tableNames.join(' + '), order.order.waiterName].filter(Boolean).join(' · ')}
          </p>
          <ol className="mt-2 grid gap-1">
            {order.log.map((entry) => (
              <li key={entry.id} className="flex flex-wrap justify-between gap-x-4">
                <span>
                  {actorName(entry.who ?? SYSTEM_NAME)}{' '}
                  {ordering(entry.action.replace('ordering.', 'audit.'))}
                </span>
                <time dateTime={entry.at} className="text-sm text-ink-soft">
                  {format.dateTime(entry.at)}
                </time>
              </li>
            ))}
          </ol>
        </Card>
      )}
    </div>
  )
}
