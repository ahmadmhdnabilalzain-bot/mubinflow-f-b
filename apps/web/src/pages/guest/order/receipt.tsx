import type { GuestReceipt } from '@mubinflow/contracts'
import { useCallback, useEffect, useState } from 'react'
import commonAr from '@/shared/i18n/locales/common/ar.json'
import commonEn from '@/shared/i18n/locales/common/en.json'
import { api } from './api.ts'
import { Brand, useBrand } from './brand.tsx'
import { ChargeRows } from './charge-rows.tsx'
import { tipFils } from './charges.ts'
import { Rate } from './rate.tsx'
import { loadTexts, problemText, tools, useText } from './text.ts'
import { Button, Field, Problem } from './ui.tsx'

/** The paper the law asks for is in Arabic whatever language the page is in, and here also in English. */
type Key = Parameters<ReturnType<typeof tools>['t']>[0]

function Both({ k, params }: { k: Key; params?: Record<string, string | number> }) {
  // Made while drawing: the texts of the two languages are not there when this file is first read.
  return (
    <>
      <bdi lang="en">{tools('en').t(k, params)}</bdi> / <bdi lang="ar">{tools('ar').t(k, params)}</bdi>
    </>
  )
}

/** The two forms of what the business wrote, each once. */
function Twice({ en, ar }: { en: string | null; ar: string | null }) {
  return (
    <>
      {en && <bdi className="block">{en}</bdi>}
      {ar && ar !== en && (
        <bdi className="block" lang="ar">
          {ar}
        </bdi>
      )}
    </>
  )
}

/** A label in both languages and what stands beside it. */
function Fact({ k, value, params }: { k: Key; value: string; params?: Record<string, string | number> }) {
  return (
    <div className="flex justify-between gap-3">
      <dt>
        <Both k={k} {...(params ? { params } : {})} />
      </dt>
      <dd className="num">
        <bdi>{value}</bdi>
      </dd>
    </div>
  )
}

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
  // A receipt is read in both languages, so it waits for both.
  const [bilingual, setBilingual] = useState(false)
  useEffect(() => {
    Promise.all([loadTexts('en'), loadTexts('ar')]).then(() => setBilingual(true))
  }, [])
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
  if (!receipt || !bilingual) return <p className="py-8 text-center">{x.t('loading')}</p>
  const { seller, totals, buyer } = receipt
  const emirate = `emirate.${seller.emirate}` as keyof typeof commonEn
  const registered = receipt.kind !== 'receipt'
  const row = (label: string, value: number) => (
    <div key={label} className="flex justify-between">
      <dt>{label}</dt>
      <dd className="num">{x.money(value)}</dd>
    </div>
  )
  return (
    <div className="grid gap-3 py-4">
      <div className="grid justify-items-center text-center">
        <Brand brand={receipt.brand} />
        <h1 className="text-xl font-bold">
          <Twice en={seller.legalName} ar={seller.legalNameAr} />
        </h1>
        <p>
          <Twice en={seller.branchName} ar={seller.branchNameAr} />
        </p>
        <p className="text-sm">
          <Twice en={seller.address} ar={seller.addressAr} />
          <bdi lang="en">{commonEn[emirate]}</bdi> /{' '}
          <bdi lang="ar">{(commonAr as Record<string, string>)[emirate]}</bdi>
        </p>
        <p className="mt-2 font-semibold">
          <Both k={registered ? 'receipt.invoice' : 'receipt.receipt'} />
        </p>
        {/* Each on its own, or a number in Latin letters and an Arabic date run into each other. */}
        <p className="text-sm num">
          <bdi>{receipt.number}</bdi> · <bdi>{x.dateTime(receipt.issuedAt)}</bdi>
        </p>
      </div>
      <dl className="grid gap-1 text-sm" data-testid="receipt-facts">
        {seller.trn && <Fact k="receipt.trn_label" value={seller.trn} />}
        {seller.tradeLicenceNo && <Fact k="receipt.licence" value={seller.tradeLicenceNo} />}
        {seller.phone && <Fact k="receipt.phone" value={seller.phone} />}
        <Fact k="receipt.supply_date" value={receipt.supplyDate} />
        {buyer && <Fact k="receipt.buyer" value={buyer.name} />}
        {buyer?.address && <Fact k="receipt.address" value={buyer.address} />}
        {buyer?.trn && <Fact k="receipt.buyer_trn" value={buyer.trn} />}
      </dl>
      <ul className="grid gap-1 border-y border-line py-3">
        {receipt.lines.map((line) => (
          <li key={line.lineId} className="flex justify-between gap-3">
            <span>
              <span className="num">
                {line.soldBy === 'weight'
                  ? `${x.t('grams', { grams: line.qty / 1000 })} · `
                  : `${line.qty / 1000} × `}
              </span>
              <Twice en={line.name} ar={line.nameAr} />
            </span>
            <span className="num">{x.money(line.amountFils)}</span>
          </li>
        ))}
      </ul>
      <dl className="grid gap-1">
        <ChargeRows linesFils={receipt.lines.reduce((sum, l) => sum + l.amountFils, 0)} totals={totals} />
        {registered && <Fact k="receipt.net" value={x.money(totals.netFils)} />}
        {registered &&
          receipt.vatBreakdown.map((v) => (
            <Fact
              key={v.category}
              k="receipt.vat_at"
              params={{ rate: v.rateBp / 100 }}
              value={x.money(v.vatFils)}
            />
          ))}
        <div className="flex justify-between text-lg font-bold">
          <dt>
            <Both k="bill.total" />
          </dt>
          <dd className="num">{x.money(totals.totalFils)}</dd>
        </div>
        {receipt.payments.map((p, i) =>
          row(
            // Numbered only where there are several.
            receipt.payments.length > 1 ? `${x.t('bill.paid')} ${i + 1}` : x.t('bill.paid'),
            p.amountFils,
          ),
        )}
        {tipFils(receipt.payments) > 0 && row(x.t('receipt.tip'), tipFils(receipt.payments))}
      </dl>
      {/* Given back since: the invoice above stands, and each credit note takes from it. */}
      {receipt.refunds.length > 0 && (
        <dl className="grid gap-1 border-t border-line pt-3" data-testid="receipt-refunds">
          {receipt.refunds.map((refund) => (
            <div key={refund.number} className="flex justify-between gap-3 font-semibold">
              <dt>
                <Both k="receipt.refunded" />
                <span className="block text-sm font-normal text-ink-soft">
                  <Both k="receipt.credit_note" /> <bdi>{refund.number}</bdi> ·{' '}
                  <bdi>{x.dateTime(refund.issuedAt)}</bdi>
                </span>
              </dt>
              <dd className="num">{x.money(-refund.totalFils)}</dd>
            </div>
          ))}
        </dl>
      )}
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
