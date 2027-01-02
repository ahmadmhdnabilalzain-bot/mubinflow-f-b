import { floorApi } from '@mubinflow/contracts'
import { useNavigate } from 'react-router'
import { GuestDesk } from '@/features/ordering/guest-desk.tsx'
import { PosHeader } from '@/features/ordering/pos-header.tsx'
import { useWaiting } from '@/features/ordering/use-waiting.ts'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, EmptyState, LinkButton } from '@/shared/ui'

/** Everyone waiting for a waiter: calls from tables and what guests sent from their phones. */
export default function CallsPage() {
  const t = useT('ordering')
  const navigate = useNavigate()
  const { loaded, ids, orders } = useWaiting()
  const tables = useApi(floorApi.listTables)
  const names = new Map((tables.data ?? []).map((table) => [table.id, table.name]))
  return (
    <div className="flex h-full flex-col">
      <PosHeader title={t('nav.calls')} />
      <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
        <GuestDesk />
        {orders.length > 0 && (
          <ul className="grid gap-2">
            {orders.map((order) => (
              <li
                key={order.id}
                className="flex flex-wrap items-center gap-3 rounded-card border-2 border-warn bg-warn-soft p-3"
              >
                <p className="me-auto text-lg font-semibold">
                  {t(order.pending > 0 ? 'calls.to_accept' : 'calls.news', {
                    name: order.tableIds.map((id) => names.get(id)).join(' + ') || `#${order.number}`,
                  })}
                </p>
                <Button size="lg" onClick={() => navigate(`/pos/order/${order.id}`)}>
                  {t('desk.open')}
                </Button>
              </li>
            ))}
          </ul>
        )}
        {loaded && ids.length === 0 && (
          <EmptyState
            title={t('calls.none')}
            body={t('calls.none_body')}
            action={
              <LinkButton to="/pos" size="lg">
                {t('nav.tables')}
              </LinkButton>
            }
          />
        )}
      </div>
    </div>
  )
}
