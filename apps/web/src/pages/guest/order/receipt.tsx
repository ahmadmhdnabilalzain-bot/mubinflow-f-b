import type { GuestReceipt } from '@mubinflow/contracts'
import { useCallback, useEffect, useState } from 'react'
import { api } from './api.ts'
import { Brand, useBrand } from './brand.tsx'
import { ChargeRows } from './charge-rows.tsx'
import { tipFils } from './charges.ts'
import { Rate } from './rate.tsx'
import { problemText, useText } from './text.ts'
import { Button, Field, Problem } from './ui.tsx'

/** A tax invoice by its private link. */
export function Receipt({ token }: { token: string }) {
  const x = useText()
  const [receipt, setReceipt] = useState<GuestReceipt | null>(null)
  const [error, setError] = useState<unknown>(null)
  const load = useCallback(() => {
    setError(null)
    api.receipt(token).then(setReceipt, setError)
  }, [token])
  useEffect(load, [load])
  useBrand(receipt?.brand)
  if (error) {
    return (
      <div className="grid gap-3 py-4">
        <Problem>{problemText(x, error)}</Problem>
        <Button look="secondary" wide onClick={load}>
          {x.t('again')}
        </Button>
      </div>
    )
  }
  if (!receipt) return <p className="py-8 text-center">{x.t('loading')}</p>
  const { seller, totals } = receipt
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
              <span className="num">
                {line.soldBy === 'weight'
                  ? `${x.t('grams', { grams: line.qty / 1000 })} · `
                  : `${line.qty / 1000} × `}
              </span>
              {x.name(line)}
            </span>
            <span className="num">{x.money(line.amountFils)}</span>
          </li>
        ))}
      </ul>
      <dl className="grid gap-1">
        <ChargeRows linesFils={receipt.lines.reduce((sum, l) => sum + l.amountFils, 0)} totals={totals} />
        {row(x.t('bill.total'), totals.totalFils, true)}
        {receipt.kind !== 'receipt' && row(x.t('bill.vat_of_it'), totals.vatFils)}
        {receipt.payments.map((p, i) =>
          row(
            // Numbered only where there are several.
            receipt.payments.length > 1 ? `${x.t('bill.paid')} ${i + 1}` : x.t('bill.paid'),
            p.amountFils,
          ),
        )}
        {tipFils(receipt.payments) > 0 && row(x.t('receipt.tip'), tipFils(receipt.payments))}
      </dl>
      <Rate ask={receipt.canRate} onSend={(answer) => api.rateReceipt(token, answer)} />
      {receipt.canSend && <Send token={token} />}
      {receipt.canEmail && <Email token={token} />}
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
  return (
    <SendBox
      field={{ type: 'tel', inputMode: 'tel', autoComplete: 'tel', maxLength: 20 }}
      label={x.t('receipt.to_phone')}
      button={x.t('receipt.send')}
      done={x.t('receipt.sent')}
      ready={(phone) => phone.trim().length >= 7}
      send={(phone) => api.sendReceipt(token, { phone, language: x.lang })}
    />
  )
}

/** To an email address, from the company's own account. */
function Email({ token }: { token: string }) {
  const x = useText()
  return (
    <SendBox
      field={{ type: 'email', inputMode: 'email', autoComplete: 'email', maxLength: 200 }}
      label={x.t('receipt.to_email')}
      button={x.t('receipt.email')}
      done={x.t('receipt.emailed')}
      ready={(email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())}
      send={(email) => api.emailReceipt(token, { email: email.trim(), language: x.lang })}
    />
  )
}

/** One address to send the receipt to, and what came of it. */
function SendBox(props: {
  field: Pick<Parameters<typeof Field>[0], 'type' | 'inputMode' | 'autoComplete' | 'maxLength'>
  label: string
  button: string
  done: string
  ready: (value: string) => boolean
  send: (value: string) => Promise<unknown>
}) {
  const x = useText()
  const [value, setValue] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const submit = async () => {
    setBusy(true)
    setError(null)
    try {
      await props.send(value)
      setSent(true)
    } catch (e) {
      setError(e)
    }
    setBusy(false)
  }
  return (
    <div className="grid gap-2 rounded-card border border-line bg-surface p-3 print:hidden">
      <Field
        {...props.field}
        label={props.label}
        ltr
        value={value}
        onChange={(next) => {
          setValue(next)
          setSent(false)
        }}
      />
      <Button wide disabled={busy || sent || !props.ready(value)} onClick={submit}>
        {props.button}
      </Button>
      {sent && (
        <p role="status" className="font-semibold">
          {props.done}
        </p>
      )}
      <Problem>{error ? problemText(x, error) : null}</Problem>
    </div>
  )
}
