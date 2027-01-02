import { type Bill, orderingApi } from '@mubinflow/contracts'
import { ArrowLeft } from 'lucide-react'
import { useNavigate, useParams } from 'react-router'
import { useOptionsText, useOtherOptionsText, useQtyText } from '@/entities/order'
import { ChargeRows } from '@/features/ordering/charge-rows.tsx'
import { useApi } from '@/shared/api'
import { useLocalName, useOtherName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, PrintButton, QrCode, QueryView } from '@/shared/ui'

/**
 * The pro-forma bill a guest sees before paying. It must not pass for a tax invoice, which is issued when they pay: no
 * tax number, and it says what it is in both languages.
 */
export default function BillPage() {
  const { checkId = '' } = useParams()
  const t = useT('ordering')
  const navigate = useNavigate()
  const bill = useApi(orderingApi.bill, { params: { id: checkId } })
  return (
    <main className="mx-auto max-w-sm p-4 text-black">
      <div className="mb-4 flex justify-between gap-2 print:hidden">
        <Button
          variant="secondary"
          size="lg"
          onClick={() => navigate(-1)}
          icon={<ArrowLeft className="size-5 rtl:-scale-x-100" aria-hidden />}
        >
          {t('common:back')}
        </Button>
        <PrintButton />
      </div>
      <QueryView query={bill}>{(data) => <Sheet bill={data} />}</QueryView>
    </main>
  )
}

function Sheet({ bill }: { bill: Bill }) {
  const t = useT('ordering')
  const localName = useLocalName()
  const format = useFormat()
  const qtyText = useQtyText()
  const optionsText = useOptionsText()
  const otherName = useOtherName()
  const otherOptions = useOtherOptionsText()
  const { seller, totals } = bill
  const row = (label: string, fils: number, strong = false) => (
    <div className={strong ? 'flex justify-between text-lg font-bold' : 'flex justify-between'}>
      <dt>{label}</dt>
      <dd className="num">{format.amount(fils)}</dd>
    </div>
  )
  return (
    <article className="relative grid gap-3 text-sm">
      {bill.practice && (
        // Across the whole bill, so that no part of it can be torn off and handed over as real.
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 grid content-around justify-items-center overflow-hidden"
        >
          {[1, 2, 3].map((n) => (
            <span key={n} className="-rotate-45 text-5xl font-black whitespace-nowrap opacity-30">
              {t('practice.across')}
            </span>
          ))}
        </div>
      )}
      <header className="text-center">
        <p className="text-lg font-bold">{seller.name}</p>
        <p>{localName({ name: seller.branchName, nameAr: seller.branchNameAr })}</p>
        {seller.address && <p>{localName({ name: seller.address, nameAr: seller.addressAr })}</p>}
        {seller.phone && <p dir="ltr">{seller.phone}</p>}
      </header>
      {bill.practice && (
        <p className="border-4 border-black py-2 text-center text-xl font-bold">{t('practice.bill')}</p>
      )}
      <h1 className="border-y border-black py-1 text-center text-base font-bold">
        {t('bill.not_invoice')}
        {bill.copy && ` · ${t('bill.copy')}`}
      </h1>
      {bill.replaces && <p className="text-center font-bold">{t('bill.replaces')}</p>}
      <p className="flex flex-wrap justify-between gap-2">
        <span>
          #{bill.orderNumber}
          {bill.tableNames.length > 0 && ` · ${bill.tableNames.join(' + ')}`}
          {bill.waiterName && ` · ${bill.waiterName}`}
        </span>
        <span>{format.dateTime(bill.printedAt)}</span>
      </p>
      {bill.buyer && <p>{t('bill.for', { name: bill.buyer.name })}</p>}
      <ul className="divide-y divide-neutral-300">
        {bill.lines.map((line) => (
          <li key={line.lineId} className="flex justify-between gap-3 py-1">
            <span>
              <span className="num">{qtyText(line)}</span> {localName(line)}
              {otherName(line) && (
                <span className="block" dir="auto">
                  {otherName(line)}
                </span>
              )}
              {line.options.length > 0 && <span className="block text-xs">{optionsText(line.options)}</span>}
              {otherOptions(line.options) && (
                <span className="block text-xs" dir="auto">
                  {otherOptions(line.options)}
                </span>
              )}
            </span>
            <span className="num">{format.amount(line.amountFils)}</span>
          </li>
        ))}
      </ul>
      <div className="grid gap-1 border-t border-black pt-2">
        <ChargeRows linesFils={bill.lines.reduce((sum, l) => sum + l.amountFils, 0)} totals={totals} />
        <dl className="grid gap-1">
          {row(t('bill.total'), totals.totalFils, true)}
          {totals.vatFils > 0 && row(t('charge.vat_of_it'), totals.vatFils)}
          {bill.paidFils > 0 && row(t('bill.paid_so_far'), bill.paidFils)}
        </dl>
      </div>
      {bill.payUrl && (
        <div className="grid justify-items-center gap-1 border-t border-black pt-2 text-center">
          <p className="font-bold">{t('qr.print')}</p>
          <QrCode value={bill.payUrl} className="w-40" />
        </div>
      )}
      {!!bill.minimumChargeFils && (
        <p className="text-center font-medium">
          {t('bill.minimum', { amount: format.money(bill.minimumChargeFils) })}
        </p>
      )}
      <p className="text-center">{t('bill.thanks')}</p>
    </article>
  )
}
