import { nightlifeApi, reservationsApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { useHasFeature } from '@/entities/account'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, useErrorText, useToast } from '@/shared/ui'
import { ReasonDialog } from './reason-dialog.tsx'
import { SpendBar } from './spend-bar.tsx'

const LIVE = ['ordering', 'nightlife']

/**
 * On a waiter's order screen: what a table with a minimum spend still has to spend, whether it is a VIP table of a
 * night or a booking that agreed to one. Nothing for other tables.
 */
export function OrderSpendMeter({ orderId }: { orderId: string }) {
  const has = useHasFeature()
  const t = useT('reservations')
  const errorText = useErrorText('reservations')
  const toast = useToast()
  const [letting, setLetting] = useState(false)
  const meter = useApi(nightlifeApi.spendMeter, {
    params: { id: orderId },
    live: LIVE,
    // Nightlife is an add-on: without it the order screen asks nothing.
    enabled: has('nightlife'),
  })
  const booked = useApi(reservationsApi.orderSpend, {
    params: { id: orderId },
    live: LIVE,
    enabled: has('reservations'),
  })
  const settle = useAction(reservationsApi.shortfall, { refreshes: [reservationsApi.orderSpend] })
  const spend = booked.data?.spend
  const shown = spend ?? meter.data
  if (!shown) return null
  const act = (body: { action: 'charge' | 'waive'; reason?: string }) =>
    settle.mutate(
      { params: { id: orderId }, body },
      { onSuccess: () => setLetting(false), onError: (error) => toast('error', errorText(error)) },
    )
  return (
    <div className="grid gap-2 border-b border-line bg-surface px-3 py-2">
      <SpendBar spent={shown.spentFils} minimum={shown.minSpendFils} />
      {spend && spend.remainingFils > 0 && (
        <div className="flex flex-wrap gap-2">
          <Button
            size="lg"
            variant="secondary"
            busy={settle.isPending}
            onClick={() => act({ action: 'charge' })}
          >
            {t('spend.charge')}
          </Button>
          <Button size="lg" variant="quiet" disabled={settle.isPending} onClick={() => setLetting(true)}>
            {t('spend.waive')}
          </Button>
        </div>
      )}
      {letting && (
        <ReasonDialog
          title={t('nightlife:minimum.let_go')}
          confirm={t('nightlife:minimum.confirm')}
          busy={settle.isPending}
          onClose={() => setLetting(false)}
          onConfirm={(reason) => act({ action: 'waive', reason })}
        />
      )}
    </div>
  )
}
