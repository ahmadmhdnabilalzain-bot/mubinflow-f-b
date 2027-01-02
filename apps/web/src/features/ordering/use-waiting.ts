import { guestOrderingApi, orderingApi } from '@mubinflow/contracts'
import { useSession } from '@/entities/session'
import { useApi } from '@/shared/api'

/** Who waits for a waiter: tables that called, and orders with something new from a guest's phone. */
export function useWaiting() {
  const { can } = useSession()
  const enabled = can('ordering.take_orders')
  const desk = useApi(guestOrderingApi.desk, { live: ['ordering.calls'], every: 30_000, enabled })
  const board = useApi(orderingApi.board, { live: ['ordering'], enabled })
  const calls = desk.data?.calls ?? []
  const orders = (board.data?.orders ?? []).filter((o) => o.pending > 0 || o.guestNewsAt)
  return {
    loaded: Boolean(desk.data && board.data),
    calls,
    orders,
    /** Changes whenever there is something new to tell. */
    ids: [...calls.map((c) => c.id), ...orders.map((o) => `${o.id}:${o.pending}:${o.guestNewsAt ?? ''}`)],
  }
}
