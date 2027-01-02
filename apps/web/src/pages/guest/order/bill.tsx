import type { GuestState } from '@mubinflow/contracts'
import { useState } from 'react'
import { api } from './api.ts'
import { ChargeRows } from './charge-rows.tsx'
import { problemText, useText } from './text.ts'
import { Button, cx, Field, Note, Problem, Sheet } from './ui.tsx'

const STATUS = {
  unpaid: 'bg-warn-soft',
  waiting: 'bg-warn-soft',
  received: 'bg-info-soft',
  making: 'bg-info-soft',
  ready: 'bg-brand-soft',
  served: 'bg-sunken',
  refused: 'bg-warn-soft',
  cancelled: 'bg-sunken',
}

const DELIVERY = { out: 'bg-info-soft', delivered: 'bg-brand-soft', failed: 'bg-warn-soft text-warn' }

/** What was sent and where it is, for the whole table, with the bill under it. */
export function Bill({ state, canCall, onPay }: { state: GuestState; canCall: boolean; onPay: () => void }) {
  const x = useText()
  const [called, setCalled] = useState<string | null>(null)
  const [error, setError] = useState<unknown>(null)
  const call = async (kind: 'waiter' | 'bill_cash' | 'bill_card' | 'manager') => {
    setError(null)
    try {
      await api.call(kind)
      setCalled(x.t(kind === 'waiter' || kind === 'manager' ? `called.${kind}` : 'called.bill'))
    } catch (e) {
      setError(e)
    }
  }
  const order = state.order
  // A dish still waiting for staff is listed, and is not yet part of the total.
  const linesFils = order?.lines.reduce((sum, l) => sum + (l.status === 'waiting' ? 0 : l.amountFils), 0) ?? 0
  return (
    <div className="grid gap-3 py-3">
      {order ? (
        <>
          <h2 className="text-xl font-bold">{x.t('bill.order', { number: order.orderNumber })}</h2>
          {order.delivery && (
            <p role="status" className={cx('rounded-card p-3 font-semibold', DELIVERY[order.delivery])}>
              {x.t(`delivery.${order.delivery}`)}
            </p>
          )}
          {order.dueAt && <p className="font-medium">{x.t('bill.due', { time: x.dateTime(order.dueAt) })}</p>}
          <ul className="grid gap-2">
            {order.lines.map((line) => (
              <li key={line.id} className="rounded-card border border-line bg-surface p-3">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="font-semibold">
                    <span className="num">
                      {line.soldBy === 'weight'
                        ? `${x.t('grams', { grams: line.qty / 1000 })} · `
                        : `${line.qty / 1000} × `}
                    </span>
                    {x.name(line)}
                  </p>
                  <p className="num">{x.money(line.amountFils)}</p>
                </div>
                {line.options.length > 0 && (
                  <p className="text-sm text-ink-soft">{line.options.map(x.name).join(x.t('list_comma'))}</p>
                )}
                {line.note && <p className="text-sm italic">{line.note}</p>}
                <p className="mt-1 flex flex-wrap items-center gap-2 text-sm">
                  <span className={cx('rounded-full px-3 py-1 font-semibold', STATUS[line.status])}>
                    {x.t(`status.${line.status}`)}
                  </span>
                  {line.mine ? x.t('bill.yours') : line.by && x.t('bill.by', { name: line.by })}
                </p>
              </li>
            ))}
          </ul>
          <dl className="grid gap-1 rounded-card border border-line bg-surface p-3">
            <ChargeRows linesFils={linesFils} totals={order.totals} />
            <div className="flex justify-between gap-3 text-lg font-bold">
              <dt>{x.t('bill.total')}</dt>
              <dd className="num">{x.money(order.totals.totalFils)}</dd>
            </div>
            <div className="flex justify-between gap-3 text-sm text-ink-soft">
              <dt>{x.t('bill.vat_of_it')}</dt>
              <dd className="num">{x.money(order.totals.vatFils)}</dd>
            </div>
            {order.paidFils > 0 && (
              <>
                <div className="flex justify-between gap-3">
                  <dt>{x.t('bill.paid')}</dt>
                  <dd className="num">{x.money(order.paidFils)}</dd>
                </div>
                <div className="flex justify-between gap-3 font-semibold">
                  <dt>{x.t('bill.open')}</dt>
                  <dd className="num">{x.money(order.openFils)}</dd>
                </div>
              </>
            )}
          </dl>
        </>
      ) : (
        state.visit === 'open' && <p className="py-6 text-center">{x.t('bill.empty')}</p>
      )}
      {state.receipts.map((receipt) => (
        <a
          key={receipt.token}
          href={`/receipt/${receipt.token}`}
          target="_blank"
          rel="noreferrer"
          className="flex min-h-12 items-center justify-between gap-3 rounded-control border border-line bg-surface px-3 font-semibold text-brand"
        >
          <span>
            {x.t('bill.receipt', { number: receipt.number })}
            {receipt.refundedFils > 0 && (
              <span className="block text-sm text-ink">
                {x.t('bill.refunded', { amount: x.money(receipt.refundedFils) })}
              </span>
            )}
          </span>
          <span className="num">{x.money(receipt.totalFils)}</span>
        </a>
      ))}
      {called && <Note>{called}</Note>}
      <Problem>{error ? problemText(x, error) : null}</Problem>
      {state.visit === 'open' && (
        <div className="grid gap-2">
          {/* Where the order waits for its money, the button above says so already. */}
          {state.canPayOnline && !state.payBy && order && order.openFils > 0 && (
            <Button wide onClick={onPay}>
              {x.t('pay.open')}
            </Button>
          )}
          {canCall && state.callWaiter && (
            <Button look="secondary" wide onClick={() => call('waiter')}>
              {x.t('call.waiter')}
            </Button>
          )}
          {canCall && order && order.openFils > 0 && (!state.blocked || state.blocked === 'paused') && (
            <div className="grid grid-cols-2 gap-2">
              <Button look="secondary" onClick={() => call('bill_cash')}>
                {x.t('call.bill_cash')}
              </Button>
              <Button look="secondary" onClick={() => call('bill_card')}>
                {x.t('call.bill_card')}
              </Button>
            </div>
          )}
          {canCall && state.callManager && (!state.blocked || state.blocked === 'paused') && (
            <Button look="quiet" wide onClick={() => call('manager')}>
              {x.t('call.manager')}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

const TIPS = [0, 500, 1000, 2000]

/** All, my dishes, a share or an amount, with a tip. The gateway's own page takes the card. */
export function Pay({ state, onClose }: { state: GuestState; onClose: () => void }) {
  const x = useText()
  const order = state.order
  const [what, setWhat] = useState<'all' | 'items' | 'share' | 'amount'>('all')
  const [ways, setWays] = useState(2)
  const [typed, setTyped] = useState('')
  const [tip, setTip] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  if (!order) return null
  const mine = order.lines.filter((l) => l.mine && l.amountFils > 0)
  const all = order.lines.reduce((s, l) => s + (l.status === 'waiting' ? 0 : l.amountFils), 0)
  const amountFils = Math.round(Number(typed.replace(',', '.')) * 100) || 0
  // The same arithmetic as the server's, to name the sum on the button.
  const due = Math.min(
    order.openFils,
    what === 'all'
      ? order.openFils
      : what === 'share'
        ? Math.ceil(order.openFils / ways)
        : what === 'amount'
          ? amountFils
          : all === 0
            ? 0
            : Math.round((mine.reduce((s, l) => s + l.amountFils, 0) * order.totals.totalFils) / all),
  )
  const pay = async () => {
    setBusy(true)
    setError(null)
    try {
      const wanted =
        what === 'all'
          ? { what }
          : what === 'share'
            ? { what, ways }
            : what === 'amount'
              ? { what, amountFils }
              : { what, lineIds: mine.map((l) => l.id) }
      const { payUrl } = await api.pay({ pay: wanted, tipFils: tip, language: x.lang })
      location.assign(payUrl)
    } catch (e) {
      setError(e)
      setBusy(false)
    }
  }
  const choice = (active: boolean) =>
    cx(
      'min-h-12 rounded-control border px-3 font-semibold',
      active ? 'border-brand bg-brand text-on-brand' : 'border-line',
    )
  return (
    <Sheet
      title={x.t('pay.title')}
      onClose={onClose}
      footer={
        <div className="grid gap-2">
          <Problem>{error ? problemText(x, error) : null}</Problem>
          <Button wide disabled={busy || due < 200} onClick={pay}>
            {x.t('pay.now', { amount: x.money(due + tip) })}
          </Button>
        </div>
      }
    >
      <div className="grid gap-4">
        {/* An order that waits for its money is paid whole: there is nothing to choose. */}
        <fieldset className="grid grid-cols-2 gap-2" hidden={Boolean(state.payBy)}>
          <legend className="mb-1 font-semibold">{x.t('pay.what')}</legend>
          {(['all', 'items', 'share', 'amount'] as const)
            // Part of the money does not start an order that waits for it.
            .filter((w) => (w === 'all' || !state.payBy) && (w !== 'items' || mine.length > 0))
            .map((w) => (
              <button
                key={w}
                type="button"
                aria-pressed={what === w}
                onClick={() => setWhat(w)}
                className={choice(what === w)}
              >
                {x.t(`pay.${w}`)}
              </button>
            ))}
        </fieldset>
        {what === 'share' && (
          <div className="flex items-center justify-center gap-4">
            <Button
              look="secondary"
              aria-label={x.t('less')}
              disabled={ways <= 2}
              onClick={() => setWays(ways - 1)}
            >
              −
            </Button>
            <output className="font-semibold">{x.t('pay.ways', { count: ways })}</output>
            <Button
              look="secondary"
              aria-label={x.t('more')}
              disabled={ways >= 30}
              onClick={() => setWays(ways + 1)}
            >
              +
            </Button>
          </div>
        )}
        {what === 'amount' && (
          <Field label={x.t('pay.amount_aed')} inputMode="decimal" ltr value={typed} onChange={setTyped} />
        )}
        <fieldset className="grid grid-cols-4 gap-2">
          <legend className="mb-1 font-semibold">{x.t('pay.tip')}</legend>
          {TIPS.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={tip === value}
              onClick={() => setTip(value)}
              className={choice(tip === value)}
            >
              {value === 0 ? x.t('pay.no_tip') : value / 100}
            </button>
          ))}
        </fieldset>
      </div>
    </Sheet>
  )
}
