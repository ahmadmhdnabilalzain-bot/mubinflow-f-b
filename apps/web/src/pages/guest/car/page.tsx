import { valetPublicApi } from '@mubinflow/contracts'
import { useParams } from 'react-router'
import { GuestShell } from '@/features/reservations/guest-shell'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { Button, EmptyState, Loading, useErrorText } from '@/shared/ui'

export default function CarPage() {
  const { branchId = '', token = '' } = useParams()
  const t = useT('nightlife')
  const name = useLocalName()
  const errorText = useErrorText('nightlife')
  const params = { branchId, token }
  const car = useApi(valetPublicApi.status, { params, every: 5_000 })
  const ask = useAction(valetPublicApi.ask, { refreshes: [valetPublicApi.status] })
  const stay = useAction(valetPublicApi.stay, { refreshes: [valetPublicApi.status] })
  if (car.error) {
    return (
      <GuestShell>
        <EmptyState title={t('valet.no_car')} />
      </GuestShell>
    )
  }
  const c = car.data
  return (
    <GuestShell>
      {!c ? (
        <Loading />
      ) : (
        <div className="grid justify-items-center gap-4 text-center">
          <h1 className="text-2xl font-semibold">
            <bdi>{name({ name: c.venueName, nameAr: c.venueNameAr })}</bdi>
          </h1>
          <p className="text-lg">
            {t('valet.number', { number: c.number })} · <bdi dir="ltr">{c.plate}</bdi>
          </p>
          <p className="text-xl font-semibold" role="status">
            {t(`valet.guest.${c.status}`)}
          </p>
          {(c.status === 'parked' || c.status === 'overnight') && (
            <Button size="lg" busy={ask.isPending} onClick={() => ask.mutate({ params })}>
              {t('valet.bring')}
            </Button>
          )}
          {(c.status === 'parked' || c.status === 'asked') && (
            <Button
              size="lg"
              variant="secondary"
              busy={stay.isPending}
              onClick={() => stay.mutate({ params })}
            >
              {t('valet.stay')}
            </Button>
          )}
          {c.taxiPhone && c.status !== 'returned' && (
            <a className="text-lg font-semibold text-brand underline" href={`tel:${c.taxiPhone}`}>
              {t('valet.taxi')} <bdi dir="ltr">{c.taxiPhone}</bdi>
            </a>
          )}
          {(ask.error ?? stay.error) && (
            <p role="alert" className="text-danger">
              {errorText(ask.error ?? stay.error)}
            </p>
          )}
        </div>
      )}
    </GuestShell>
  )
}
