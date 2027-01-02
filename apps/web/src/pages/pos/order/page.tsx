import { catalogApi, type Order, orderingApi } from '@mubinflow/contracts'
import { useParams } from 'react-router'
import { OrderScreen } from '@/features/ordering/order-screen.tsx'
import { PosHeader } from '@/features/ordering/pos-header.tsx'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { askServer } from '@/shared/lib/ask-server.ts'
import { ErrorState, Loading } from '@/shared/ui'

export default function OrderPage() {
  const { id = '' } = useParams()
  const t = useT('ordering')
  const order = useApi(orderingApi.order, { params: { id }, live: ['ordering', 'payments'] })
  const { channel, areaId, guest } = (order.data ?? {}) as Partial<Order>
  const guestTags = guest?.tags?.join(',')
  const menu = useApi(catalogApi.sellableMenu, {
    query: {
      channel: channel ?? 'waiter',
      ...(areaId ? { areaId } : {}),
      ...(guestTags ? { guestTags } : {}),
    },
    enabled: Boolean(channel),
    // A timed price starts and ends by the clock, which nothing announces.
    every: 60_000,
    live: ['catalog'],
  })
  const failed = order.error ?? menu.error
  if (order.data && menu.data) {
    return (
      <OrderScreen
        key={order.data.id}
        order={order.data}
        menu={menu.data}
        refreshMenu={() => askServer(async () => (await menu.refetch()).data)}
      />
    )
  }
  return (
    <div className="flex h-full flex-col">
      <PosHeader title={t('nav.order')} />
      {failed ? <ErrorState error={failed} onRetry={() => order.refetch()} /> : <Loading />}
    </div>
  )
}
