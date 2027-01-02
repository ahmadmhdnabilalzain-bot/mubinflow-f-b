import type { GuestReceipt } from '@mubinflow/contracts'
import { useEffect, useState } from 'react'
import { api } from './api.ts'
import { Brand, useBrand } from './brand.tsx'
import { problemText, useText } from './text.ts'
import { Button, Problem } from './ui.tsx'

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
  const sums: [string, number][] = [
    [x.t('bill.discount'), -totals.discountFils],
    [x.t('bill.service'), totals.serviceChargeFils],
    [x.t('bill.municipality'), totals.municipalityFeeFils],
  ]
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
        <p className="text-sm num">
          {receipt.number} · {x.dateTime(receipt.issuedAt)}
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
        {sums.filter(([, v]) => v !== 0).map(([label, v]) => row(label, v))}
        {row(x.t('bill.total'), totals.totalFils, true)}
        {receipt.kind !== 'receipt' && row(x.t('bill.vat_of_it'), totals.vatFils)}
        {receipt.payments.map((p, i) => row(`${x.t('bill.paid')} ${i + 1}`, p.amountFils + p.tipFils))}
      </dl>
      <div className="print:hidden">
        <Button look="secondary" wide onClick={() => print()}>
          {x.t('receipt.print')}
        </Button>
      </div>
    </div>
  )
}
