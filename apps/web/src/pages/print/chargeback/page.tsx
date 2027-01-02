import { paymentsApi } from '@mubinflow/contracts'
import { useParams } from 'react-router'
import { Evidence } from '@/features/payments/chargeback-evidence.tsx'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { LinkButton, PrintButton, QueryView } from '@/shared/ui'

/** The evidence of one case on paper, to send to the card company. */
export default function ChargebackPrintPage() {
  const { id = '' } = useParams()
  const t = useT('payments')
  const detail = useApi(paymentsApi.chargeback, { params: { id } })
  return (
    <QueryView query={detail}>
      {(data) => (
        <main className="mx-auto grid max-w-[210mm] gap-4 p-6 text-black">
          <div className="flex gap-2" data-no-print>
            <PrintButton />
            <LinkButton to={`/money/chargebacks/${id}`} variant="quiet">
              {t('common:close')}
            </LinkButton>
          </div>
          <h1 className="text-2xl font-bold">
            {t('chargeback.title', { number: data.chargeback.invoiceNumber ?? '' })}
          </h1>
          <p>{data.chargeback.reason}</p>
          <Evidence detail={data} />
        </main>
      )}
    </QueryView>
  )
}
