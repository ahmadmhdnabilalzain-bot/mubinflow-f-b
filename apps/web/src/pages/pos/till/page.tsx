import { floorApi, type OrderSummary, orderingApi, paymentsApi } from '@mubinflow/contracts'
import { TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useSession } from '@/entities/session'
import { PendingTerminalTasks } from '@/features/nightlife/terminal-tasks.tsx'
import { TillHeader } from '@/features/payments/till-header.tsx'
import { call, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  Dialog,
  EmptyState,
  LinkButton,
  QueryView,
  ScreenBody,
  useErrorText,
  useToast,
} from '@/shared/ui'

/** Where a cashier starts: the shift, the bills waiting for money and what needs a decision. */
export default function TillPage() {
  const t = useT('payments')
  const ordering = useT('ordering')
  const format = useFormat()
  const navigate = useNavigate()
  const toast = useToast()
  const errorText = useErrorText('payments')
  const { can } = useSession()
  const till = useApi(paymentsApi.till, { live: ['payments'] })
  const board = useApi(orderingApi.board, { live: ['ordering'], enabled: can('ordering.take_orders') })
  const tables = useApi(floorApi.listTables)
  const names = new Map((tables.data ?? []).map((table) => [table.id, table.name]))
  const [choose, setChoose] = useState<{ id: string; label: string }[] | null>(null)

  /** Straight to the money when there is one bill to pay. */
  const open = async (order: OrderSummary) => {
    try {
      const full = await call(orderingApi.order, { params: { id: order.id } })
      const unpaid = full.checks.filter((c) => c.status === 'open')
      const [only] = unpaid
      if (!only) return navigate(`/pos/order/${order.id}`)
      if (unpaid.length === 1) return navigate(`/pos/pay/${only.id}`)
      setChoose(
        unpaid.map((c) => ({
          id: c.id,
          label: `${t('till.bill_number', { number: c.number })} · ${format.money(c.openFils)}`,
        })),
      )
    } catch (error) {
      toast('error', errorText(error))
    }
  }

  const shift = till.data?.shift
  const doubts = till.data?.doubts ?? 0
  return (
    <div className="flex h-full flex-col">
      <TillHeader title={t('nav.till')} />
      <ScreenBody className="p-3 sm:p-4">
        <PendingTerminalTasks />
        <div className="mx-auto grid max-w-5xl gap-4">
          {till.data && (
            <div
              className={`flex flex-wrap items-center justify-between gap-3 rounded-card border p-4 ${shift ? 'border-line bg-surface' : 'border-warn bg-warn-soft'}`}
            >
              <p className="font-semibold">
                {shift
                  ? t('till.shift_open', { drawer: shift.drawer, time: format.time(shift.openedAt) })
                  : t('till.no_shift')}
              </p>
              <LinkButton to="/pos/shift" size="lg" variant={shift ? 'secondary' : 'primary'}>
                {shift ? t('till.my_shift') : t('till.open_shift')}
              </LinkButton>
            </div>
          )}
          {doubts > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border-2 border-warn bg-warn-soft p-4">
              <p className="flex items-center gap-2 font-semibold">
                <TriangleAlert className="size-5" aria-hidden />
                {t('till.doubts', { count: doubts })}
              </p>
              <LinkButton to="/pos/doubts" size="lg">
                {t('till.see_doubts')}
              </LinkButton>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <LinkButton to="/pos/counter" size="lg">
              {t('till.new_sale')}
            </LinkButton>
            <LinkButton to="/pos/sales" size="lg" variant="secondary">
              {t('till.past_sales')}
            </LinkButton>
            <LinkButton to="/pos/accounts" size="lg" variant="secondary">
              {t('accounts.open')}
            </LinkButton>
            <LinkButton to="/pos/deposits" size="lg" variant="secondary">
              {t('till.deposits')}
            </LinkButton>
            <LinkButton to="/pos/gift-cards" size="lg" variant="secondary">
              {t('till.gift_cards')}
            </LinkButton>
            <LinkButton to="/pos/subscriptions" size="lg" variant="secondary">
              {t('meal.title')}
            </LinkButton>
          </div>
          {can('ordering.take_orders') && (
            <section aria-labelledby="open-bills" className="grid gap-2">
              <h2 id="open-bills" className="font-semibold">
                {t('till.open_bills')}
              </h2>
              <QueryView query={board}>
                {({ orders: board }) => {
                  // The floor shows every order. Here only what money still has to be taken for, and how much.
                  const orders = board.flatMap((o) =>
                    o.toPayFils === null ? [] : [{ ...o, toPayFils: o.toPayFils }],
                  )
                  return orders.length === 0 ? (
                    <EmptyState title={t('till.no_bills')} body={t('till.no_bills_hint')} />
                  ) : (
                    <ul className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-2">
                      {orders.map((order) => (
                        <li key={order.id} className="grid">
                          <button
                            type="button"
                            onClick={() => void open(order)}
                            className={`grid min-h-24 content-between gap-1 rounded-card border p-3 text-start ${order.state === 'bill_asked' ? 'border-warn bg-warn-soft' : 'border-line bg-surface'}`}
                          >
                            <span className="text-lg font-semibold">
                              {order.tableIds.map((id) => names.get(id)).join(', ') || `#${order.number}`}
                            </span>
                            <span className="text-sm text-ink-soft">
                              {order.state === 'bill_asked'
                                ? t('till.bill_asked')
                                : (order.customerName ?? ordering(`channel.${order.channel}`))}
                            </span>
                            <span className="font-medium num">{format.money(order.toPayFils)}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )
                }}
              </QueryView>
            </section>
          )}
        </div>
      </ScreenBody>
      <Dialog open={choose !== null} onClose={() => setChoose(null)} title={t('till.which_bill')}>
        <div className="grid gap-2">
          {choose?.map((bill) => (
            <Button
              key={bill.id}
              size="lg"
              variant="secondary"
              onClick={() => navigate(`/pos/pay/${bill.id}`)}
            >
              {bill.label}
            </Button>
          ))}
        </div>
      </Dialog>
    </div>
  )
}
