import { type AssetSale, ledgerApi } from '@mubinflow/contracts'
import { ArrowLeft } from 'lucide-react'
import { useNavigate, useParams } from 'react-router'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, PrintButton, QueryView } from '@/shared/ui'

/** The tax invoice for equipment that was sold. Both languages on one sheet, as buyers expect. */
export default function AssetSalePage() {
  const { id = '' } = useParams()
  const t = useT('common')
  const navigate = useNavigate()
  const sale = useApi(ledgerApi.assetSale, { params: { id } })
  return (
    <main className="mx-auto max-w-2xl px-5 py-6 text-black">
      <div className="mb-5 flex justify-between gap-3 print:hidden">
        <Button
          variant="quiet"
          icon={<ArrowLeft className="size-4 rtl:-scale-x-100" aria-hidden />}
          onClick={() => navigate(-1)}
        >
          {t('back')}
        </Button>
        <PrintButton />
      </div>
      <QueryView query={sale}>{(data) => <Sheet sale={data} />}</QueryView>
    </main>
  )
}

function Sheet({ sale }: { sale: AssetSale }) {
  const t = useT('ledger')
  const format = useFormat()
  const registered = !!sale.seller.trn
  const row = (label: string, fils: number, strong = false) => (
    <div className={strong ? 'flex justify-between text-lg font-bold' : 'flex justify-between'}>
      <dt>{label}</dt>
      <dd>
        <bdi className="num">{format.money(fils)}</bdi>
      </dd>
    </div>
  )
  return (
    <article className="grid gap-4">
      <h1 className="text-xl font-bold">{t(registered ? 'sale_doc.title' : 'sale_doc.title_no_vat')}</h1>
      <div className="grid gap-4 sm:grid-cols-2">
        <p>
          <span className="block text-sm">{t('sale_doc.seller')}</span>
          <span className="block font-semibold">{sale.seller.legalName}</span>
          {sale.seller.legalNameAr && <span className="block">{sale.seller.legalNameAr}</span>}
          {sale.seller.address && <span className="block">{sale.seller.address}</span>}
          {sale.seller.trn && <span className="block">{t('sale_doc.trn', { trn: sale.seller.trn })}</span>}
        </p>
        <p>
          <span className="block text-sm">{t('sale_doc.buyer')}</span>
          <span className="block font-semibold">{sale.buyer.name}</span>
          {sale.buyer.address && <span className="block">{sale.buyer.address}</span>}
          {sale.buyer.trn && <span className="block">{t('sale_doc.trn', { trn: sale.buyer.trn })}</span>}
        </p>
      </div>
      <p className="flex flex-wrap justify-between gap-3">
        <span>{t('sale_doc.number', { number: sale.number })}</span>
        <span>{format.date(sale.date)}</span>
      </p>
      <p className="border-y border-black py-2">{t('sale_doc.line', { name: sale.name })}</p>
      <dl className="grid gap-1">
        {registered && row(t('sale_doc.net'), sale.netFils)}
        {registered && row(t('sale_doc.vat'), sale.vatFils)}
        {row(t('sale_doc.total'), sale.totalFils, true)}
      </dl>
    </article>
  )
}
