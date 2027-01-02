import type { PayLinkPage as Page } from '@mubinflow/contracts'
import { useCallback, useEffect, useState } from 'react'
import { api } from './api.ts'
import { OtherWays } from './other-ways.tsx'
import { problemText, useText } from './text.ts'
import { Button, Note, Problem } from './ui.tsx'

const ASK_EVERY_MS = 6000

/** What staff sent a link for: a bill, a deposit or an account, what it asks and a button to pay it. */
export function PayLinkPage({ token }: { token: string }) {
  const x = useText()
  const [link, setLink] = useState<Page | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  // Kept once heard: the address is tidied and later answers no longer say it.
  const [returned, setReturned] = useState(false)
  const [phone, setPhone] = useState('')
  const load = useCallback(() => {
    const query = new URLSearchParams(location.search)
    // Back from the payment company: the server asks it before it answers. Not after they turned back.
    const payment = query.has('cancelled') ? null : query.get('payment')
    return api.payLink(token, payment).then((next) => {
      setLink(next)
      if (next.returned) setReturned(true)
      if (payment && !next.confirming) history.replaceState(null, '', location.pathname)
    }, setError)
  }, [token])
  useEffect(() => {
    load()
    const timer = setInterval(() => !document.hidden && load(), ASK_EVERY_MS)
    return () => clearInterval(timer)
  }, [load])

  if (error && !link) return <Problem>{problemText(x, error)}</Problem>
  if (!link) return <p className="py-8 text-center">{x.t('loading')}</p>
  const pay = async (provider?: string) => {
    setBusy(true)
    setError(null)
    try {
      const { payUrl } = await api.payLinkPay(token, {
        language: x.lang,
        ...(provider ? { provider, ...(phone.trim() ? { phone: phone.trim() } : {}) } : {}),
      })
      location.assign(payUrl)
    } catch (e) {
      setError(e)
      setBusy(false)
      load()
    }
  }
  const branch = (x.lang === 'ar' && link.branchAr) || link.branch
  const what =
    link.purpose === 'check'
      ? x.t('paylink.bill', { number: link.orderNumber ?? '' })
      : x.t(link.purpose === 'deposit' ? 'paylink.deposit' : 'paylink.account')
  const payable = link.state === 'open' || link.state === 'part_paid'
  return (
    <div className="grid gap-3 py-6 text-center">
      <header className="grid gap-1">
        <h1 className="text-2xl font-bold">{link.venue}</h1>
        <p className="text-ink-soft">{branch}</p>
        <p className="font-medium">{what}</p>
      </header>
      <p className="text-4xl font-bold num">{x.money(payable ? link.remainingFils : link.amountFils)}</p>
      {payable && link.billOpenFils !== null && link.remainingFils < link.billOpenFils && (
        <Note>{x.t('paylink.part', { total: x.money(link.billOpenFils) })}</Note>
      )}
      {returned && <Note>{x.t('payment.returned')}</Note>}
      {link.confirming ? (
        <p role="status">{x.t('paylink.confirming')}</p>
      ) : (
        !payable && (
          <p role="status" className="rounded-control bg-brand-soft p-3 font-semibold">
            {x.t(`paylink.state.${link.state as 'paid' | 'expired' | 'withdrawn' | 'closed'}`)}
          </p>
        )
      )}
      <Problem>{error ? problemText(x, error) : null}</Problem>
      {payable && !link.confirming && (
        <>
          <p className="text-sm text-ink-soft">
            {x.t('paylink.until', { time: x.dateTime(link.expiresAt) })}
          </p>
          <Button wide disabled={busy} onClick={() => pay()}>
            {x.t('pay.now', { amount: x.money(link.remainingFils) })}
          </Button>
          {link.otherWays && (
            <OtherWays ways={link.otherWays} busy={busy} phone={phone} onPhone={setPhone} onChoose={pay} />
          )}
        </>
      )}
    </div>
  )
}
