import type { KioskBill } from '@mubinflow/contracts'
import { useCallback, useEffect, useState } from 'react'
import { QrCode } from '@/shared/ui/qr.tsx'
import { api } from './api.ts'
import { problemText, useText } from './text.ts'
import { Button, Problem } from './ui.tsx'

/**
 * Paying at the kiosk, after ordering: the code of the bill for the guest's own phone, and the card machine standing
 * here where there is one. Where the venue takes neither, nothing is shown: the guest pays at the counter.
 */
export function KioskPay() {
  const x = useText()
  const [bill, setBill] = useState<KioskBill | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const load = useCallback(() => api.kioskBill().then(setBill, () => undefined), [])
  useEffect(() => {
    load()
    const timer = setInterval(load, 2000)
    return () => clearInterval(timer)
  }, [load])
  if (!bill) return null
  if (bill.state === 'paid') {
    return (
      <p role="status" className="rounded-control bg-brand-soft p-4 text-2xl font-bold">
        {x.t('kiosk.paid')}
      </p>
    )
  }
  if (!bill.url && !bill.machine) return null
  const card = async () => {
    setBusy(true)
    setError(null)
    try {
      await api.kioskCard()
      await load()
    } catch (e) {
      setError(e)
    }
    setBusy(false)
  }
  return (
    <div className="mx-auto grid w-full max-w-sm justify-items-stretch gap-3">
      <p className="text-3xl font-bold num">{x.money(bill.openFils)}</p>
      {bill.state === 'ask_staff' ? (
        <Problem>{x.t('kiosk.ask_staff')}</Problem>
      ) : bill.state === 'card' ? (
        <p role="status" className="rounded-control bg-brand-soft p-4 text-xl font-semibold">
          {x.t('kiosk.card_waiting')}
        </p>
      ) : (
        <>
          {bill.state === 'declined' && <Problem>{x.t('kiosk.declined')}</Problem>}
          {bill.machine && (
            <Button wide disabled={busy} onClick={card}>
              {x.t('kiosk.card')}
            </Button>
          )}
          {bill.url && (
            <>
              <p className="text-xl">{x.t('kiosk.scan')}</p>
              <QrCode value={bill.url} className="mx-auto w-full max-w-64" />
            </>
          )}
        </>
      )}
      <Problem>{error ? problemText(x, error) : null}</Problem>
    </div>
  )
}
