import { valetApi } from '@mubinflow/contracts'
import { useHasFeature } from '@/entities/account'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, useErrorText, useToast } from '@/shared/ui'

/** On the pay screen: the car that belongs to this bill, and a button to have it brought while they pay. */
export function BillCar({ orderId }: { orderId: string }) {
  const t = useT('nightlife')
  const toast = useToast()
  const errorText = useErrorText('nightlife')
  const has = useHasFeature()
  const found = useApi(valetApi.forOrder, {
    params: { id: orderId },
    live: ['nightlife'],
    enabled: has('nightlife'),
  })
  const ask = useAction(valetApi.askForOrder, { refreshes: [valetApi.forOrder] })
  const car = found.data?.car
  if (!car) return null
  return (
    <div className="mx-auto mb-3 flex w-full max-w-2xl flex-wrap items-center justify-between gap-2 rounded-card border border-line bg-surface p-3">
      <p className="font-semibold">
        {t('valet.number', { number: car.number })} · <bdi dir="ltr">{car.plate}</bdi> ·{' '}
        {t(`valet.status.${car.status}`)}
      </p>
      {car.status === 'parked' && (
        <Button
          size="lg"
          variant="secondary"
          busy={ask.isPending}
          onClick={() =>
            ask.mutate({ params: { id: orderId } }, { onError: (e) => toast('error', errorText(e)) })
          }
        >
          {t('valet.bring_now')}
        </Button>
      )}
    </div>
  )
}
