import { type Check, type Order, orderingApi } from '@mubinflow/contracts'
import { Printer } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useQtyText } from '@/entities/order'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Badge, Button, Dialog, LinkButton, useErrorText, useToast } from '@/shared/ui'
import { ChargeRows } from './charge-rows.tsx'
import { CompanyForm } from './company-form.tsx'
import { PayQrDialog } from './pay-qr.tsx'
import { SplitBill } from './split-bill.tsx'

const REFRESH = [orderingApi.order, orderingApi.board]

/** Splitting the bill and printing it. Taking the money is the till's work. */
export function BillDialog({
  order,
  unsent,
  onClose,
}: {
  order: Order
  unsent: number
  onClose: () => void
}) {
  const t = useT('ordering')
  const format = useFormat()
  const billable = order.lines.filter((l) => l.state === 'draft' || l.state === 'sent')
  const open = order.status === 'open'
  return (
    <Dialog open onClose={onClose} title={t('bill.title')} size="lg">
      <div className="grid gap-5">
        {unsent > 0 && <p className="rounded-card bg-warn-soft p-3">{t('bill.unsent', { count: unsent })}</p>}
        {open && billable.length > 0 && order.paidFils === 0 && <SplitBill order={order} />}
        <ul className="grid gap-3 sm:grid-cols-2">
          {order.checks
            .filter((c) => c.lines.length > 0)
            .map((check) => (
              <CheckCard
                key={check.id}
                check={check}
                count={order.checks.length}
                seats={seatsOn(order, check)}
              />
            ))}
        </ul>
        {billable.length === 0 && <p className="text-ink-soft">{t('bill.empty')}</p>}
        <p className="flex justify-between border-t border-line pt-3 text-lg font-semibold">
          <span>{t('bill.order_total')}</span>
          <span className="num">{format.money(order.totals.totalFils)}</span>
        </p>
      </div>
    </Dialog>
  )
}

/** The seats whose dishes are all that is on this bill. None when dishes of no seat are on it too. */
function seatsOn(order: Order, check: Check): number[] {
  const seats = check.lines.map((l) => order.lines.find((line) => line.id === l.lineId)?.seat ?? null)
  if (seats.some((seat) => seat === null)) return []
  return [...new Set(seats as number[])].toSorted((a, b) => a - b)
}

function CheckCard({ check, count, seats }: { check: Check; count: number; seats: number[] }) {
  const t = useT('ordering')
  const localName = useLocalName()
  const format = useFormat()
  const qtyText = useQtyText()
  const { can } = useSession()
  const toast = useToast()
  const errorText = useErrorText('ordering')
  const navigate = useNavigate()
  const onError = (e: unknown) => toast('error', errorText(e))
  const print = useAction(orderingApi.printBill, {
    refreshes: REFRESH,
    onDone: () => navigate(`/print/bill/${check.id}`),
  })
  const free = useAction(orderingApi.closeFree, { refreshes: REFRESH })
  const [company, setCompany] = useState(false)
  const [scan, setScan] = useState(false)
  const payable = check.status === 'open' && check.totals.totalFils > 0
  // Only where the venue's payment company is connected is there a code to show.
  const qr = useApi(orderingApi.payQr, { params: { id: check.id }, enabled: payable, live: ['payments'] })
  return (
    <li className="grid content-start gap-2 rounded-card border border-line p-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">
          {count > 1 ? t('bill.check', { number: check.number }) : t('bill.one_check')}
          {count > 1 &&
            seats.length > 0 &&
            ` · ${seats.map((seat) => t('seat.number', { seat })).join(' · ')}`}
        </h3>
        {check.status === 'paid' && (
          <Badge tone="good">{t('bill.paid', { number: check.invoiceNumber ?? '' })}</Badge>
        )}
      </div>
      <ul className="text-sm">
        {check.lines.map((line) => (
          <li key={line.lineId} className="flex justify-between gap-2">
            <span>
              <span className="num">{qtyText(line)}</span> {localName(line)}
            </span>
            <span className="num">{format.amount(line.amountFils)}</span>
          </li>
        ))}
      </ul>
      <ChargeRows linesFils={check.lines.reduce((sum, l) => sum + l.amountFils, 0)} totals={check.totals} />
      <p className="flex justify-between font-semibold">
        <span>{t('ticket.total')}</span>
        <span className="num">{format.money(check.totals.totalFils)}</span>
      </p>
      {check.paidFils > 0 && check.status === 'open' && (
        <p className="flex justify-between">
          <span>{t('bill.still_open')}</span>
          <span className="num">{format.money(check.openFils)}</span>
        </p>
      )}
      {check.buyer && <p className="text-sm">{t('bill.for', { name: check.buyer.name })}</p>}
      {check.status === 'open' && check.totals.totalFils > 0 && can('payments.take') && (
        <LinkButton to={`/pos/pay/${check.id}`} size="lg">
          {t('payments:pay.now')}
        </LinkButton>
      )}
      <Button
        size="lg"
        busy={print.isPending}
        icon={<Printer className="size-5" aria-hidden />}
        onClick={() => print.mutate({ params: { id: check.id } }, { onError })}
      >
        {check.billPrints > 0 ? t('bill.print_again') : t('bill.print')}
      </Button>
      {payable && qr.data?.url && (
        <Button size="lg" variant="secondary" onClick={() => setScan(true)}>
          {t('qr.show')}
        </Button>
      )}
      {scan && <PayQrDialog checkId={check.id} onClose={() => setScan(false)} />}
      {check.status === 'open' && check.totals.totalFils === 0 && (
        <Button
          size="lg"
          variant="secondary"
          onClick={() => free.mutate({ params: { id: check.id } }, { onError })}
        >
          {t('bill.close_free')}
        </Button>
      )}
      {check.status === 'open' && (
        <Button variant="quiet" size="lg" aria-expanded={company} onClick={() => setCompany(!company)}>
          {t('bill.company')}
        </Button>
      )}
      {company && <CompanyForm checkId={check.id} buyer={check.buyer} onSaved={() => setCompany(false)} />}
    </li>
  )
}
