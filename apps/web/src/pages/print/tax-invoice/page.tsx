import { taxApi } from '@mubinflow/contracts'
import { useParams } from 'react-router'
import { Receipt } from '@/features/tax/receipt'
import { useApi } from '@/shared/api'
import { QueryView } from '@/shared/ui'

export default function InvoicePrintPage() {
  const { id = '' } = useParams()
  const query = useApi(taxApi.invoiceDocument, { params: { id } })
  return <QueryView query={query}>{(doc) => <Receipt doc={doc} />}</QueryView>
}
