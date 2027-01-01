import { purchasingApi } from '@mubinflow/contracts'
import { useParams } from 'react-router'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { PrintButton, QueryView } from '@/shared/ui'

export default function PurchaseOrderSheet() {
  const t = useT('purchasing')
  const name = useLocalName()
  const format = useFormat()
  const { id = '' } = useParams()
  const order = useApi(purchasingApi.order, { params: { id } })
  return (
    <main className="mx-auto max-w-2xl p-6">
      <QueryView query={order}>
        {(o) => (
          <>
            <div className="mb-6 flex items-start justify-between gap-4">
              <div>
                <h1 className="text-2xl font-semibold">{t('sheet.title', { number: o.number })}</h1>
                <p>
                  {o.companyName} <span className="text-ink-soft">{o.branchName}</span>
                </p>
                <p className="text-ink-soft">{format.date(o.createdAt)}</p>
              </div>
              <PrintButton />
            </div>
            <p className="mb-4">
              <span className="text-ink-soft">{t('sheet.to')} </span>
              {name(o.supplier)}
              {o.supplier.contactName ? ` (${o.supplier.contactName})` : ''}
              {o.supplier.phone && (
                <bdi dir="ltr" className="block">
                  {o.supplier.phone}
                </bdi>
              )}
            </p>
            <table className="w-full text-start">
              <thead>
                <tr className="border-b border-line">
                  <th className="py-2 text-start">{t('ingredient')}</th>
                  <th className="py-2 text-end">{t('pack_count')}</th>
                  <th className="py-2 text-end">{t('pack_price')}</th>
                </tr>
              </thead>
              <tbody>
                {o.lines.map((l) => (
                  <tr key={l.id} className="border-b border-line">
                    <td className="py-2">{name({ name: l.ingredientName, nameAr: l.ingredientNameAr })}</td>
                    <td className="py-2 text-end">
                      <bdi>
                        {t('orders.packs', { count: format.number(l.packs / 1_000), pack: l.packName })}
                      </bdi>
                    </td>
                    <td className="py-2 text-end num">{format.amount(l.priceFils)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-3 text-end font-semibold">
              {t('sheet.total', { amount: format.money(o.totalFils) })}
            </p>
            {o.expectedOn && <p className="mt-4">{t('message.date', { date: format.date(o.expectedOn) })}</p>}
            {o.note && <p className="mt-2">{o.note}</p>}
          </>
        )}
      </QueryView>
    </main>
  )
}
