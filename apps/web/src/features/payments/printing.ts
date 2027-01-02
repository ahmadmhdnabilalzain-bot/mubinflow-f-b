import { paymentsApi, type ReceiptDocument } from '@mubinflow/contracts'
import { useCallback } from 'react'
import { useNavigate } from 'react-router'
import { call } from '@/shared/api'

/**
 * A receipt printer with its cash drawer. The package for devices puts one in with setReceiptPrinter; until then
 * the browser prints, and the drawer is opened by hand.
 */
export interface ReceiptPrinter {
  print(document: ReceiptDocument): Promise<void>
  openDrawer(): Promise<void>
}

let installed: ReceiptPrinter | null = null

export function setReceiptPrinter(printer: ReceiptPrinter | null): void {
  installed = printer
}

/** Does nothing without a connected drawer. A drawer that does not answer never holds up a sale. */
export const openCashDrawer = () => void installed?.openDrawer().catch(() => undefined)

export function usePrintReceipt() {
  const navigate = useNavigate()
  return useCallback(
    async (invoiceId: string) => {
      const page = `/print/receipt/${invoiceId}?size=80`
      if (!installed) return void navigate(page)
      try {
        await installed.print(await call(paymentsApi.receipt, { params: { id: invoiceId } }))
        await call(paymentsApi.printed, { params: { id: invoiceId } })
      } catch {
        navigate(page)
      }
    },
    [navigate],
  )
}
