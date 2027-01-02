import { subscriptionApi } from '@mubinflow/contracts'
import { useParams } from 'react-router'
import { Receipt } from '@/features/tax/receipt'
import { useApi } from '@/shared/api'
import { QueryView } from '@/shared/ui'

/** The seller's tax invoice for one period of the subscription. */
export default function SubscriptionInvoicePage() {
  const { id = '' } = useParams()
  const invoice = useApi(subscriptionApi.chargeInvoice, { params: { id } })
  return <QueryView query={invoice}>{(doc) => <Receipt doc={doc} onPrinted={() => undefined} />}</QueryView>
}
