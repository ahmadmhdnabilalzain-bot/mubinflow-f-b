import { floorApi, orderingApi } from '@mubinflow/contracts'
import { TriangleAlert } from 'lucide-react'
import { useSession } from '@/entities/session'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'

/** What is still owed in the branch, as the till's "Bills to pay" counts it. */
export function useUnpaidBills() {
  const { can } = useSession()
  const board = useApi(orderingApi.board, {
    live: ['ordering', 'payments'],
    enabled: can('ordering.take_orders'),
  })
  const tables = useApi(floorApi.listTables)
  const names = new Map((tables.data ?? []).map((table) => [table.id, table.name]))
  return (board.data?.orders ?? []).flatMap((order) =>
    order.toPayFils && order.toPayFils > 0 && !order.practice
      ? [
          {
            id: order.id,
            name: order.tableIds.map((id) => names.get(id)).join(', ') || `#${order.number}`,
            toPayFils: order.toPayFils,
          },
        ]
      : [],
  )
}

/** Said before a drawer is closed, so that no table is forgotten over the night. */
export function UnpaidBills({ bills }: { bills: ReturnType<typeof useUnpaidBills> }) {
  const t = useT('payments')
  const format = useFormat()
  if (bills.length === 0) return null
  return (
    <div role="alert" className="grid gap-1 rounded-card border-2 border-warn bg-warn-soft p-4">
      <p className="flex items-center gap-2 font-semibold">
        <TriangleAlert className="size-5" aria-hidden />
        {t('shift.unpaid')}
      </p>
      <ul>
        {bills.map((bill) => (
          <li key={bill.id} className="flex justify-between gap-4">
            <span>{bill.name}</span>
            <span className="num">{format.money(bill.toPayFils)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
