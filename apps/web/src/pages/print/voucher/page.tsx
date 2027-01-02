import { ledgerApi } from '@mubinflow/contracts'
import { useParams } from 'react-router'
import { useSession } from '@/entities/session'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { PrintButton, QueryView } from '@/shared/ui'

export default function VoucherPage() {
  const t = useT('ledger')
  const format = useFormat()
  const { me } = useSession()
  const { id = '' } = useParams()
  const query = useApi(ledgerApi.getPayment, { params: { id } })
  return (
    <QueryView query={query}>
      {(payment) => (
        <main className="mx-auto max-w-[210mm] p-6 text-black">
          <div className="mb-4" data-no-print>
            <PrintButton />
          </div>
          <p className="font-semibold">{me.company.legalName || me.company.name}</p>
          <h1 className="text-2xl font-bold">{t('voucher.title')}</h1>
          <dl className="my-4 grid gap-1">
            {[
              [t('pay.supplier'), payment.supplierName],
              [t('date'), format.date(payment.date)],
              [t('pay.method'), t(`pay.method_${payment.method}`)],
              ...(payment.reference ? [[t('pay.reference'), payment.reference]] : []),
              ...(payment.chequeDate ? [[t('pay.cheque_date'), format.date(payment.chequeDate)]] : []),
            ].map(([label, value]) => (
              <div key={label} className="flex justify-between gap-3">
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <table className="w-full border-collapse">
            <thead>
              <tr className="border-b border-black">
                <th scope="col" className="py-1 text-start">
                  {t('pay.bill')}
                </th>
                <th scope="col" className="py-1 text-start">
                  {t('date')}
                </th>
                <th scope="col" className="py-1 text-end">
                  {t('amount')}
                </th>
              </tr>
            </thead>
            <tbody>
              {payment.bills.map((b) => (
                <tr key={b.number} className="border-b border-black/20">
                  <td className="py-1">{b.number}</td>
                  <td className="py-1">{format.date(b.date)}</td>
                  <td className="py-1 text-end num">{format.amount(b.amountFils)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-3 flex justify-between font-bold">
            <span>{t('voucher.total')}</span>
            <span>{format.money(payment.totalFils)}</span>
          </p>
          <div className="mt-16 flex justify-between gap-8">
            <p className="flex-1 border-t border-black pt-1">{t('voucher.paid_by')}</p>
            <p className="flex-1 border-t border-black pt-1">{t('voucher.received_by')}</p>
          </div>
        </main>
      )}
    </QueryView>
  )
}
