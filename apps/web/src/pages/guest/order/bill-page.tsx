import type { GuestBill } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { useCallback, useEffect, useState } from 'react'
import { api } from './api.ts'
import { Brand, useBrand } from './brand.tsx'
import { ChargeRows } from './charge-rows.tsx'
import { FairSheet } from './screens.tsx'
import { problemText, useText } from './text.ts'
import { Button, cx, Note, Problem } from './ui.tsx'

const TIPS = [0, 500, 1000, 2000]
const SHARES = [1, 2, 3, 4]

/** This phone's own number: pressing Pay again finds the same payment page. */
function payer(): string {
  const KEY = 'mf.payer'
  try {
    const known = localStorage.getItem(KEY)
    if (known) return known
    const made = newId()
    localStorage.setItem(KEY, made)
    return made
  } catch {
    // Private browsing without storage: each press is a payment of its own.
    return newId()
  }
}

/** What a caller was sent: their order, what it costs and a button to pay it. */
export function BillPage({ token }: { token: string }) {
  const x = useText()
  const [bill, setBill] = useState<GuestBill | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [tip, setTip] = useState(0)
  const [ways, setWays] = useState(1)
  const [phone, setPhone] = useState('')
  const [busy, setBusy] = useState(false)
  const [fair, setFair] = useState(false)
  const [paid, setPaid] = useState<'waiting' | 'paid' | 'failed' | 'in_doubt' | 'returned' | null>(null)
  useBrand(bill?.brand)
  const load = useCallback(() => api.bill(token).then((next) => setBill(next), setError), [token])
  useEffect(() => {
    load()
    const timer = setInterval(() => !document.hidden && load(), 6000)
    return () => clearInterval(timer)
  }, [load])

  // Back from the payment company's page.
  useEffect(() => {
    const id = new URLSearchParams(location.search).get('payment')
    if (!id) return
    let timer: ReturnType<typeof setTimeout>
    const ask = async () => {
      // The session may have run out while they were on the payment page.
      const next = await api
        .checkBillPayment(id)
        .catch(() => api.openBill(token).then(() => api.checkBillPayment(id)))
        .catch(() => null)
      if (next) setPaid(next.returned ? 'returned' : next.state)
      if (next?.state === 'waiting' && !location.search.includes('cancelled')) timer = setTimeout(ask, 2000)
      else {
        history.replaceState(null, '', location.pathname)
        load()
      }
    }
    ask()
    return () => clearTimeout(timer)
  }, [token, load])

  if (error && !bill) return <Problem>{problemText(x, error)}</Problem>
  if (!bill) return <p className="py-8 text-center">{x.t('loading')}</p>
  const amountFils = Math.ceil(bill.openFils / ways)
  const pay = async (provider?: string, personId?: string) => {
    setBusy(true)
    setError(null)
    try {
      await api.openBill(token)
      const { payUrl } = await api.payOpenedBill({
        tipFils: tip,
        language: x.lang,
        ...(bill.oneBill ? { payer: payer(), amountFils } : {}),
        ...(personId ? { personId } : {}),
        ...(provider ? { provider, ...(phone.trim() ? { phone: phone.trim() } : {}) } : {}),
      })
      location.assign(payUrl)
    } catch (e) {
      setError(e)
      setBusy(false)
      setFair(false)
    }
  }
  const openFair = () =>
    api.openBill(token).then(
      () => setFair(true),
      (e: unknown) => setError(e),
    )
  return (
    <div className="grid gap-3 py-3">
      <header className="grid justify-items-center gap-1 text-center">
        <Brand brand={bill.brand} />
        <h1 className="text-2xl font-bold">{x.name(bill)}</h1>
        <p className="text-ink-soft">{x.t('bill.number', { number: bill.orderNumber })}</p>
        {bill.dueAt && <p className="font-medium">{x.t('bill.due', { time: x.dateTime(bill.dueAt) })}</p>}
      </header>
      {paid === 'in_doubt' && <Note>{x.t('payment.in_doubt', { amount: x.money(bill.openFils) })}</Note>}
      {paid === 'returned' && <Note>{x.t('payment.returned')}</Note>}
      {bill.state === 'cancelled' && <Problem>{x.t('bill.cancelled')}</Problem>}
      {bill.state === 'paid' && (
        <p role="status" className="rounded-control bg-brand-soft p-3 font-semibold">
          {x.t('bill.paid_all')}
        </p>
      )}
      {bill.payBy && bill.state === 'open' && <Note>{x.t('bill.held', { time: x.time(bill.payBy) })}</Note>}
      {bill.lines.length > 0 && (
        <ul className="grid gap-1 rounded-card border border-line bg-surface p-3">
          {bill.lines.map((line, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a bill's lines have no identity of their own here
            <li key={i} className="flex justify-between gap-3">
              <span>
                <span className="num">
                  {line.weighed ? `${x.t('grams', { grams: line.qty / 1000 })} · ` : `${line.qty / 1000} × `}
                </span>
                {x.name(line)}
              </span>
              <span className="num">{x.money(line.amountFils)}</span>
            </li>
          ))}
          <li>
            <dl className="grid gap-1">
              <ChargeRows
                linesFils={bill.lines.reduce((sum, l) => sum + l.amountFils, 0)}
                totals={bill.totals}
              />
            </dl>
          </li>
          <li className="mt-1 flex justify-between gap-3 border-t border-line pt-2 text-lg font-bold">
            <span>{x.t('bill.total')}</span>
            <span className="num">{x.money(bill.totals.totalFils)}</span>
          </li>
        </ul>
      )}
      {bill.expired && <Problem>{x.t('error.bill_code_old')}</Problem>}
      {bill.canPay && bill.state === 'open' && (
        <>
          {bill.oneBill && (
            <fieldset className="grid grid-cols-4 gap-2">
              <legend className="mb-1 font-semibold">{x.t('bill.share')}</legend>
              {SHARES.map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-pressed={ways === n}
                  onClick={() => setWays(n)}
                  className={cx(
                    'min-h-12 rounded-control border font-semibold',
                    ways === n ? 'border-brand bg-brand text-on-brand' : 'border-line',
                  )}
                >
                  {n === 1 ? x.t('bill.share_all') : `1/${n}`}
                </button>
              ))}
            </fieldset>
          )}
          <fieldset className="grid grid-cols-4 gap-2">
            <legend className="mb-1 font-semibold">{x.t('pay.tip')}</legend>
            {TIPS.map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={tip === value}
                onClick={() => setTip(value)}
                className={cx(
                  'min-h-12 rounded-control border font-semibold',
                  tip === value ? 'border-brand bg-brand text-on-brand' : 'border-line',
                )}
              >
                {value === 0 ? x.t('pay.no_tip') : value / 100}
              </button>
            ))}
          </fieldset>
          {bill.oneBill && (
            <Button look="secondary" wide onClick={openFair}>
              {x.t('fair.open')}
            </Button>
          )}
          {fair && (
            <FairSheet
              onClose={() => setFair(false)}
              onPay={(personId) => pay(undefined, personId)}
              busy={busy}
            />
          )}
          <Button wide disabled={busy} onClick={() => pay()}>
            {x.t('pay.now', { amount: x.money(amountFils + tip) })}
          </Button>
          {bill.otherWays && (
            <section aria-label={x.t('bill.other_ways')} className="grid gap-2">
              <h2 className="font-semibold">{x.t('bill.other_ways')}</h2>
              {bill.otherWays.some((way) => way.asksPhone) && (
                <label className="grid gap-1">
                  {x.t('bill.mobile')}
                  <input
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    dir="ltr"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="min-h-12 rounded-control border border-line bg-surface px-3"
                  />
                </label>
              )}
              {bill.otherWays.map((way) => (
                <Button
                  key={way.id}
                  wide
                  disabled={busy || (way.asksPhone && phone.trim().length < 9)}
                  onClick={() => pay(way.id)}
                >
                  {x.lang === 'ar' ? way.name.ar : way.name.en}
                </Button>
              ))}
            </section>
          )}
        </>
      )}
      <Problem>{error ? problemText(x, error) : null}</Problem>
      {bill.receiptToken && (
        <a className="text-center font-semibold text-brand underline" href={`/receipt/${bill.receiptToken}`}>
          {x.t('payment.receipt')}
        </a>
      )}
    </div>
  )
}
