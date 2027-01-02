import type { GuestReceipt } from '@mubinflow/contracts'
import { billRows } from '@mubinflow/core'
import { useEffect, useState } from 'react'
import { api } from './api.ts'
import { Brand, useBrand } from './brand.tsx'
import { Rate } from './rate.tsx'
import { problemText, useText } from './text.ts'
import { Button, Field, Problem } from './ui.tsx'

/** A tax invoice by its private link. */
export function Receipt({ token }: { token: string }) {
  const x = useText()
  const [receipt, setReceipt] = useState<GuestReceipt | null>(null)
  const [error, setError] = useState<unknown>(null)
  useEffect(() => {
    api.receipt(token).then(setReceipt, setError)
  }, [token])
  useBrand(receipt?.brand)
  if (error) return <Problem>{problemText(x, error)}</Problem>
  if (!receipt) return <p className="py-8 text-center">{x.t('loading')}</p>
  const { seller, totals } = receipt
  const { added, included } = billRows(
    totals,
    receipt.lines.reduce((sum, l) => sum + l.amountFils, 0),
  )
  const row = (label: string, value: number, strong = false) => (
    <div key={label} className={strong ? 'flex justify-between text-lg font-bold' : 'flex justify-between'}>
      <dt>{label}</dt>
      <dd className="num">{x.money(value)}</dd>
    </div>
  )
  return (
    <div className="grid gap-3 py-4">
      <div className="grid justify-items-center text-center">
        <Brand brand={receipt.brand} />
        <h1 className="text-xl font-bold">{(x.lang === 'ar' && seller.legalNameAr) || seller.legalName}</h1>
        <p>{(x.lang === 'ar' && seller.branchNameAr) || seller.branchName}</p>
        <p className="text-sm">{(x.lang === 'ar' && seller.addressAr) || seller.address}</p>
        {seller.trn && <p className="text-sm num">{x.t('receipt.trn', { trn: seller.trn })}</p>}
        <p className="mt-2 font-semibold">
          {x.t(receipt.kind === 'receipt' ? 'receipt.receipt' : 'receipt.invoice')}
        </p>
        {/* Each on its own, or a number in Latin letters and an Arabic date run into each other. */}
        <p className="text-sm num">
          <bdi>{receipt.number}</bdi> · <bdi>{x.dateTime(receipt.issuedAt)}</bdi>
        </p>
      </div>
      <ul className="grid gap-1 border-y border-line py-3">
        {receipt.lines.map((line) => (
          <li key={line.lineId} className="flex justify-between gap-3">
            <span>
              <span className="num">{line.soldBy === 'weight' ? '' : `${line.qty / 1000} × `}</span>
              {x.name(line)}
            </span>
            <span className="num">{x.money(line.amountFils)}</span>
          </li>
        ))}
      </ul>
      <dl className="grid gap-1">
        {added.map((r) => row(x.t(r.key === 'vat' ? 'bill.vat_added' : `bill.${r.key}`), r.fils))}
        {totals.roundingFils !== 0 && row(x.t('bill.rounding'), totals.roundingFils)}
        {row(x.t('bill.total'), totals.totalFils, true)}
        {receipt.kind !== 'receipt' && row(x.t('bill.vat_of_it'), totals.vatFils)}
        {included.map((r) => row(x.t(`bill.in_prices.${r.key as 'discount'}`), r.fils))}
        {receipt.payments.map((p, i) =>
          row(
            // Numbered only where there are several.
            receipt.payments.length > 1 ? `${x.t('bill.paid')} ${i + 1}` : x.t('bill.paid'),
            p.amountFils + p.tipFils,
          ),
        )}
      </dl>
      <Rate ask={receipt.canRate} onSend={(answer) => api.rateReceipt(token, answer)} />
      {receipt.canSend && <Send token={token} />}
      <div className="print:hidden">
        <Button look="secondary" wide onClick={() => print()}>
          {x.t('receipt.print')}
        </Button>
      </div>
    </div>
  )
}

/** To the guest's own mobile, by whatever the venue has connected. */
function Send({ token }: { token: string }) {
  const x = useText()
  const [phone, setPhone] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const send = async () => {
    setBusy(true)
    setError(null)
    try {
      await api.sendReceipt(token, { phone, language: x.lang })
      setSent(true)
    } catch (e) {
      setError(e)
    }
    setBusy(false)
  }
  return (
    <div className="grid gap-2 rounded-card border border-line bg-surface p-3 print:hidden">
      <Field
        label={x.t('receipt.to_phone')}
        type="tel"
        inputMode="tel"
        autoComplete="tel"
        ltr
        value={phone}
        onChange={(value) => {
          setPhone(value)
          setSent(false)
        }}
        maxLength={20}
      />
      <Button wide disabled={busy || sent || phone.trim().length < 7} onClick={send}>
        {x.t('receipt.send')}
      </Button>
      {sent && (
        <p role="status" className="font-semibold">
          {x.t('receipt.sent')}
        </p>
      )}
      <Problem>{error ? problemText(x, error) : null}</Problem>
    </div>
  )
}
