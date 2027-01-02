import { paymentsApi } from '@mubinflow/contracts'
import { useCallback } from 'react'
import { useParams } from 'react-router'
import { Receipt } from '@/features/tax/receipt'
import { call, useApi } from '@/shared/api'
import { QueryView } from '@/shared/ui'

/** A tax invoice printed at the till, by anybody who takes money. */
export default function TillReceiptPage() {
  const { id = '' } = useParams()
  const query = useApi(paymentsApi.receipt, { params: { id } })
  const printed = useCallback(
    () => void call(paymentsApi.printed, { params: { id } }).catch(() => undefined),
    [id],
  )
  return (
    <QueryView query={query}>{(doc) => <Receipt doc={doc} onPrinted={printed} home="/pos/till" />}</QueryView>
  )
}
