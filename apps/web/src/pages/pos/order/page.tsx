import { catalogApi, type Order, orderingApi } from '@mubinflow/contracts'
import { useParams } from 'react-router'
import { OrderScreen } from '@/features/ordering/order-screen.tsx'
import { PosHeader } from '@/features/ordering/pos-header.tsx'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { ErrorState, Loading } from '@/shared/ui'

export default function OrderPage() {
  const { id = '' } = useParams()
  const t = useT('ordering')
  const order = useApi(orderingApi.order, { params: { id }, live: ['ordering'] })
  const channel = (order.data as Order | undefined)?.channel
  const menu = useApi(catalogApi.sellableMenu, {
    query: { channel: channel ?? 'waiter' },
    enabled: Boolean(channel),
    live: ['catalog'],
  })
  const failed = order.error ?? menu.error
  if (order.data && menu.data) return <OrderScreen key={order.data.id} order={order.data} menu={menu.data} />
  return (
    <div className="flex h-full flex-col">
      <PosHeader title={t('nav.order')} />
      {failed ? <ErrorState error={failed} onRetry={() => order.refetch()} /> : <Loading />}
    </div>
  )
}
