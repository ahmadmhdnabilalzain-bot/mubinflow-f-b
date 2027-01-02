import { devicesApi } from '@mubinflow/contracts'
import { useCallback } from 'react'
import { useNavigate } from 'react-router'
import { call } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useToast } from '@/shared/ui'

/**
 * Prints a receipt again on the receipt printer. Without one, or when the server cannot be reached, the receipt
 * opens for the browser to print. The drawer is opened by the server, where the money is written down.
 */
export function usePrintReceipt() {
  const navigate = useNavigate()
  const toast = useToast()
  const t = useT('devices')
  return useCallback(
    async (invoiceId: string) => {
      const page = `/print/receipt/${invoiceId}?size=80`
      try {
        const { jobIds } = await call(devicesApi.printReceipt, { body: { invoiceId } })
        if (jobIds.length) toast('done', t('receipt.sent'))
        else navigate(page)
      } catch {
        navigate(page)
      }
    },
    [navigate, toast, t],
  )
}
