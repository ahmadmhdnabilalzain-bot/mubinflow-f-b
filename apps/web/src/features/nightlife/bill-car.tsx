import { valetApi } from '@mubinflow/contracts'
import { useHasFeature } from '@/entities/account'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, useErrorText, useToast } from '@/shared/ui'

/**
 * On the pay screen: the car that belongs to this bill, to be brought or left, and after drinks the number to call
 * a ride with.
 */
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
  const stays = useAction(valetApi.stayForOrder, { refreshes: [valetApi.forOrder] })
  const car = found.data?.car
  const taxi = found.data?.taxiPhone
  if (!car && !taxi) return null
  const failed = { onError: (e: unknown) => toast('error', errorText(e)) }
  return (
    <div className="mx-auto mb-3 grid w-full max-w-2xl gap-2 rounded-card border border-line bg-surface p-3">
      {taxi && (
        <p>
          {t('valet.offer_taxi')}{' '}
          <bdi dir="ltr" className="font-semibold">
            {taxi}
          </bdi>
        </p>
      )}
      {car && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-semibold">
            {t('valet.number', { number: car.number })} · <bdi dir="ltr">{car.plate}</bdi> ·{' '}
            {t(`valet.status.${car.status}`)}
          </p>
          <div className="flex flex-wrap gap-2">
            {(car.status === 'parked' || car.status === 'overnight') && (
              <Button
                size="lg"
                variant="secondary"
                busy={ask.isPending}
                onClick={() => ask.mutate({ params: { id: orderId } }, failed)}
              >
                {t('valet.bring_now')}
              </Button>
            )}
            {taxi && (car.status === 'parked' || car.status === 'asked') && (
              <Button
                size="lg"
                variant="secondary"
                busy={stays.isPending}
                onClick={() => stays.mutate({ params: { id: orderId } }, failed)}
              >
                {t('valet.leave_here')}
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
