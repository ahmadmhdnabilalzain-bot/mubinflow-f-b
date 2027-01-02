import { type Intercompany, taxApi } from '@mubinflow/contracts'
import { useParams } from 'react-router'
import { useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { PrintButton, QueryView } from '@/shared/ui'

/** The invoice between two of the business's companies, for stock one sent to the other. */
export default function IntercompanyPage() {
  const { id = '' } = useParams()
  const query = useApi(taxApi.intercompanyDocument, { params: { id } })
  return <QueryView query={query}>{(data) => <Paper data={data} />}</QueryView>
}

function Paper({ data }: { data: Intercompany }) {
  const t = useT('tax')
  const { lang } = useI18n()
  const format = useFormat()
  const party = (p: Intercompany['seller'], title: string) => (
    <div className="grid gap-0.5">
      <p className="text-sm">{title}</p>
      <p className="font-semibold">{(lang === 'ar' && p.nameAr) || p.name}</p>
      <p>{(lang === 'ar' && p.addressAr) || p.address}</p>
      {p.trn && (
        <p>
          {t('between.trn')} <bdi dir="ltr">{p.trn}</bdi>
        </p>
      )}
    </div>
  )
  const vat = data.vatFils
  return (
    <main className="mx-auto grid max-w-[210mm] gap-4 p-6 text-black">
      <div data-no-print>
        <PrintButton />
      </div>
      <h1 className="text-2xl font-bold">
        {t(
          data.disregarded
            ? 'between.note_title'
            : data.returned
              ? 'between.credit_title'
              : 'between.invoice_title',
        )}
      </h1>
      <p>
        <bdi dir="ltr">{data.number}</bdi> · {format.date(data.date)}
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        {party(data.seller, t('between.seller'))}
        {party(data.buyer, t('between.buyer'))}
      </div>
      <dl className="grid gap-1">
        {[
          [t(data.returned ? 'between.goods_back' : 'between.goods'), format.money(data.netFils)],
          [t('invoices.vat'), format.money(vat)],
          [t('between.total'), format.money(data.netFils + vat)],
        ].map(([label, value]) => (
          <div key={label} className="flex justify-between gap-3 border-b border-black/20 py-1">
            <dt>{label}</dt>
            <dd className="num">{value}</dd>
          </div>
        ))}
      </dl>
    </main>
  )
}
