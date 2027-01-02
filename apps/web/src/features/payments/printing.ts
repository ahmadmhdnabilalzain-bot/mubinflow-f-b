import { devicesApi } from '@mubinflow/contracts'
import { useCallback } from 'react'
import { useNavigate } from 'react-router'
import { ApiError, useAction } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useErrorText, useToast } from '@/shared/ui'

/**
 * Prints a receipt again on the receipt printer. Without one, or when the server cannot be reached, the receipt
 * opens for the browser to print. An older receipt asks for a manager. The drawer is opened by the server, where
 * the money is written down.
 */
export function usePrintReceipt() {
  const navigate = useNavigate()
  const toast = useToast()
  const t = useT('devices')
  const errorText = useErrorText('devices')
  const { mutate } = useAction(devicesApi.printReceipt)
  return useCallback(
    (invoiceId: string) => {
      const page = `/print/receipt/${invoiceId}?size=80`
      mutate(
        { body: { invoiceId } },
        {
          onSuccess: ({ jobIds }) => {
            if (jobIds.length) toast('done', t('receipt.sent'))
            else navigate(page)
          },
          onError: (error) => {
            if (error instanceof ApiError && error.code === 'forbidden') toast('error', errorText(error))
            else navigate(page)
          },
        },
      )
    },
    [mutate, navigate, toast, t, errorText],
  )
}
