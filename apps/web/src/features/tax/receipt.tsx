import { type ReceiptDocument, taxApi } from '@mubinflow/contracts'
import { unitPriceSold } from '@mubinflow/core'
import { useEffect, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router'
import { ReceiptPrinterButton } from '@/features/devices/receipt-button'
import { useAction } from '@/shared/api'
import { useT } from '@/shared/i18n'
import commonAr from '@/shared/i18n/locales/common/ar.json'
import commonEn from '@/shared/i18n/locales/common/en.json'
import ar from '@/shared/i18n/locales/tax/ar.json'
import en from '@/shared/i18n/locales/tax/en.json'
import { Button, PrintButton } from '@/shared/ui'

type Key = keyof typeof en

/** The paper always carries both languages, whatever language the screen is in. */
const both = (key: Key) => ({ en: en[key], ar: (ar as Record<string, string>)[key] ?? en[key] })

const aed = (fils: number) =>
  (fils / 100).toLocaleString('en-AE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const when = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Dubai',
  }).format(new Date(iso))
const percent = (bp: number) => `${bp / 100}%`

function Pair({ k, value, strong }: { k: Key; value?: string | undefined; strong?: boolean }) {
  const text = both(k)
  return (
    <div
      className={
        strong
          ? 'flex items-baseline justify-between gap-2 text-[1.15em] font-bold'
          : 'flex items-baseline justify-between gap-2'
      }
    >
      <span>
        {text.en} / <bdi lang="ar">{text.ar}</bdi>
      </span>
      {value !== undefined && <bdi className="num whitespace-nowrap">{value}</bdi>}
    </div>
  )
}

/** One figure of a line under its name, for paper too narrow for columns. */
function Figure({ k, value }: { k: Key; value: string }) {
  const text = both(k)
  return (
    <span className="me-2 inline-block">
      {text.en} <bdi lang="ar">{text.ar}</bdi> <bdi className="num">{value}</bdi>
    </span>
  )
}

function titleKey(doc: ReceiptDocument): Key {
  if (doc.type === 'credit_note') return doc.kind === 'receipt' ? 'doc.refund_receipt' : 'doc.credit_note'
  return doc.kind === 'receipt' ? 'doc.receipt' : 'doc.tax_invoice'
}

export function Receipt({
  doc,
  onPrinted,
  home = '/money/invoices',
}: {
  doc: ReceiptDocument
  /** Where "Close" leads when the paper was the first thing opened here. */
  home?: string
  /** For somebody who prints but may not use the tax screens, such as a waiter who takes money. */
  onPrinted?: () => void
}) {
  const t = useT('tax')
  const [search] = useSearchParams()
  const narrow = search.get('size') === '80'
  const title = both(titleKey(doc))
  const [copy, setCopy] = useState(doc.copy)
  const navigate = useNavigate()
  const location = useLocation()
  // Back to where the person came from. A browser closes only a tab that a script or a link opened, so on a till
  // without a Back button asking it to close did nothing.
  const close = () => {
    if (location.key !== 'default') return navigate(-1)
    window.close()
    navigate(home, { replace: true })
  }
  const mark = useAction(taxApi.markPrinted)
  const { mutate } = mark
  useEffect(() => {
    const printed = () => {
      if (onPrinted) onPrinted()
      else mutate({ params: { id: doc.id } })
      setCopy(true)
    }
    window.addEventListener('afterprint', printed)
    return () => window.removeEventListener('afterprint', printed)
  }, [doc.id, mutate, onPrinted])
  const { seller, buyer, totals, credit } = doc
  const code = `emirate.${seller.emirate}` as keyof typeof commonEn
  const emirate = { en: commonEn[code], ar: (commonAr as Record<string, string>)[code] ?? commonEn[code] }
  // A full tax invoice carries quantity, unit price, rate and VAT of each line, on narrow paper too.
  const detailed = doc.kind === 'full'
  const vatOf = (line: ReceiptDocument['lines'][number]) =>
    `${line.vatCategory === 'S' ? percent(doc.vatBp) : line.vatCategory} · ${aed(line.vatFils)}`
  return (
    <main
      // Bilingual paper, English first: it reads left to right in an Arabic screen too. The Arabic has its own.
      dir="ltr"
      className={
        narrow
          ? 'mx-auto w-[80mm] max-w-full p-2 text-[12px] text-black'
          : 'mx-auto w-full max-w-[210mm] p-6 text-[14px] text-black'
      }
    >
      <style>{narrow ? '@page { size: 80mm auto; margin: 3mm }' : '@page { size: A4; margin: 12mm }'}</style>
      <div className="mb-4 flex gap-2" data-no-print>
        <PrintButton />
        <ReceiptPrinterButton id={doc.id} type={doc.type} />
        <Button variant="quiet" onClick={close}>
          {t('common:close')}
        </Button>
      </div>
      <header className="mb-3 text-center">
        <h1 className="text-[1.5em] font-bold">
          {title.en}
          <bdi lang="ar" className="block">
            {title.ar}
          </bdi>
        </h1>
        {copy && (
          <p className="font-bold">
            {en['doc.copy']} / <bdi lang="ar">{ar['doc.copy']}</bdi>
          </p>
        )}
        <p className="mt-2 font-semibold">{seller.legalName}</p>
        {seller.legalNameAr && (
          <p lang="ar" dir="rtl">
            {seller.legalNameAr}
          </p>
        )}
        <p>
          {[seller.branchName, seller.address].filter(Boolean).join(', ')}, {emirate.en} /{' '}
          <bdi lang="ar">{emirate.ar}</bdi>
        </p>
        {seller.addressAr && (
          <p lang="ar" dir="rtl">
            {seller.addressAr}
          </p>
        )}
        {seller.phone && <p dir="ltr">{seller.phone}</p>}
      </header>
      <section className="grid gap-0.5 border-y border-black py-2">
        {seller.trn && <Pair k="doc.trn" value={seller.trn} />}
        {seller.tradeLicenceNo && <Pair k="doc.licence" value={seller.tradeLicenceNo} />}
        <Pair k="doc.number" value={doc.number} />
        <Pair k="doc.issued" value={when(doc.issuedAt)} />
        {doc.supplyDate !== doc.businessDay && <Pair k="doc.supply_date" value={doc.supplyDate} />}
        {doc.orderNumber && (
          <Pair k="doc.order" value={[doc.orderNumber, doc.tableName].filter(Boolean).join(' · ')} />
        )}
        {doc.replacesNumber && <Pair k="doc.replaces" value={doc.replacesNumber} />}
      </section>
      {buyer && (
        <section className="grid gap-0.5 border-b border-black py-2">
          <Pair k="doc.buyer" value={buyer.name} />
          {buyer.address && <Pair k="doc.address" value={buyer.address} />}
          {buyer.trn && <Pair k="doc.buyer_trn" value={buyer.trn} />}
        </section>
      )}
      {credit && (
        <section className="grid gap-0.5 border-b border-black py-2">
          <Pair
            k="doc.original_invoice"
            value={`${credit.invoiceNumber} · ${when(credit.invoiceIssuedAt)}`}
          />
          <Pair k="doc.original_total" value={aed(credit.originalTotalFils)} />
          <Pair k="doc.corrected_total" value={aed(credit.correctedTotalFils)} />
          <Pair k="doc.difference" value={aed(totals.totalFils)} />
          <Pair k="doc.reason" value={credit.reason} />
        </section>
      )}
      <table className="my-2 w-full border-collapse">
        <thead>
          <tr className="border-b border-black text-start align-bottom">
            {(narrow
              ? (['doc.item', 'doc.amount'] as const)
              : (['doc.item', 'doc.qty', 'doc.price', 'doc.vat_column', 'doc.amount'] as const)
            ).map((k, i) => (
              <th
                key={k}
                scope="col"
                className={i === 0 ? 'py-1 text-start font-semibold' : 'py-1 text-end font-semibold'}
              >
                {both(k).en}
                <span className="block">
                  <bdi lang="ar">{both(k).ar}</bdi>
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {doc.lines.map((line) => (
            <tr key={line.lineId} className="border-b border-black/20 align-top">
              <td className="py-1">
                {narrow &&
                  !detailed &&
                  (line.soldBy === 'weight' ? `${line.qty / 1000} g · ` : `${line.qty / 1000} × `)}
                {line.name}
                {line.nameAr && (
                  <span className="block">
                    <bdi lang="ar">{line.nameAr}</bdi>
                  </span>
                )}
                {line.options.map((o) => (
                  <span key={`${o.optionId}${o.name}`} className="block ps-3">
                    + {o.name}
                    {o.nameAr && (
                      <>
                        {' · '}
                        <bdi lang="ar">{o.nameAr}</bdi>
                      </>
                    )}
                  </span>
                ))}
                {line.discountFils > 0 && (
                  <span className="block">
                    {en['doc.discount']} <bdi lang="ar">{ar['doc.discount']}</bdi>{' '}
                    <bdi>-{aed(line.discountFils)}</bdi>
                  </span>
                )}
                {narrow && detailed && (
                  <span className="block" data-testid="line-detail">
                    <Figure k="doc.qty" value={String(line.qty / 1000)} />
                    <Figure k="doc.price" value={aed(unitPriceSold(line))} />
                    <Figure k="doc.vat_column" value={vatOf(line)} />
                  </span>
                )}
              </td>
              {!narrow && (
                <>
                  <td className="py-1 text-end num">
                    {line.soldBy === 'weight' ? `${line.qty / 1000} g` : line.qty / 1000}
                  </td>
                  <td className="py-1 text-end num">
                    {aed(unitPriceSold(line))}
                    {line.soldBy === 'weight' && ' / kg'}
                  </td>
                  <td className="py-1 text-end num">
                    <bdi>{vatOf(line)}</bdi>
                  </td>
                </>
              )}
              <td className="py-1 text-end num">{aed(line.amountFils)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <section className="grid gap-0.5 border-t border-black pt-2">
        {totals.discountFils > 0 && <Pair k="doc.discount" value={aed(totals.discountFils)} />}
        <Pair k="doc.net" value={aed(totals.netFils)} />
        {totals.serviceChargeFils !== 0 && (
          <Pair k="doc.service_charge" value={aed(totals.serviceChargeFils)} />
        )}
        {totals.municipalityFeeFils !== 0 && <Pair k="doc.fee" value={aed(totals.municipalityFeeFils)} />}
        {doc.kind !== 'receipt' &&
          doc.vatBreakdown.map((v) => (
            <div key={v.category} className="flex justify-between gap-2">
              <span>
                {en['doc.vat']} / <bdi lang="ar">{ar['doc.vat']}</bdi> <bdi>{percent(v.rateBp)}</bdi> (
                {en['doc.on']} <bdi>{aed(v.taxableFils)}</bdi>)
              </span>
              <bdi className="num">{aed(v.vatFils)}</bdi>
            </div>
          ))}
        {totals.roundingFils !== 0 && <Pair k="doc.rounding" value={aed(totals.roundingFils)} />}
        <Pair k="doc.total" value={`AED ${aed(totals.totalFils)}`} strong />
        {doc.payments.map((p, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: two payments can be alike in every field
          <Pair key={i} k={`doc.method_${p.method}` as Key} value={aed(p.amountFils)} />
        ))}
        {doc.payments.some((p) => p.tipFils > 0) && (
          <Pair k="doc.tip" value={aed(doc.payments.reduce((s, p) => s + p.tipFils, 0))} />
        )}
      </section>
      {doc.kind !== 'receipt' && (
        <p className="mt-3 text-center">
          {en['doc.currency_note']}
          <bdi lang="ar" className="block">
            {ar['doc.currency_note']}
          </bdi>
        </p>
      )}
    </main>
  )
}
