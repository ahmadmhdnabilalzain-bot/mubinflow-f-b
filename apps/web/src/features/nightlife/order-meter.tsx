import { nightlifeApi } from '@mubinflow/contracts'
import { useApi } from '@/shared/api'
import { SpendBar } from './spend-bar.tsx'

/** On a waiter's order screen: what a VIP table still has to spend. Nothing for other tables. */
export function OrderSpendMeter({ orderId }: { orderId: string }) {
  const meter = useApi(nightlifeApi.spendMeter, { params: { id: orderId }, live: ['ordering', 'nightlife'] })
  if (!meter.data) return null
  return (
    <div className="border-b border-line bg-surface px-3 py-2">
      <SpendBar spent={meter.data.spentFils} minimum={meter.data.minSpendFils} />
    </div>
  )
}
