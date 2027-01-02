import { orderingApi } from '@mubinflow/contracts'
import { useErrorText, useToast } from '@/shared/ui'

const REFRESH = [orderingApi.order, orderingApi.board]

/** One action of the order, with its result told the same way everywhere. */
export function useOrderAction(onDone: () => void) {
  const toast = useToast()
  const errorText = useErrorText('ordering')
  return {
    refreshes: REFRESH,
    onDone,
    onError: (e: unknown) => toast('error', errorText(e)),
  }
}
