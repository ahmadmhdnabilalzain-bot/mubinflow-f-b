import { nightlifeApi } from '@mubinflow/contracts'
import { useHasFeature } from '@/entities/account'
import { useApi } from '@/shared/api'
import { SpendBar } from './spend-bar.tsx'

/** On a waiter's order screen: what a VIP table still has to spend. Nothing for other tables. */
export function OrderSpendMeter({ orderId }: { orderId: string }) {
  const has = useHasFeature()
  const meter = useApi(nightlifeApi.spendMeter, {
    params: { id: orderId },
    live: ['ordering', 'nightlife'],
    // Nightlife is an add-on: without it the order screen asks nothing.
    enabled: has('nightlife'),
  })
  if (!meter.data) return null
  return (
    <div className="border-b border-line bg-surface px-3 py-2">
      <SpendBar spent={meter.data.spentFils} minimum={meter.data.minSpendFils} />
    </div>
  )
}
