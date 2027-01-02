import { type CourierJob, channelsApi, type Delivery } from '@mubinflow/contracts'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, useErrorText, useToast } from '@/shared/ui'

const REFRESH = [channelsApi.deliveries, channelsApi.courierCosts]

/** Calls another company's rider for an order: the couriers side by side first, then the booking. */
export function CallCourier({ delivery }: { delivery: Delivery }) {
  const t = useT('channels')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('channels')
  const onError = (e: unknown) => toast('error', errorText(e))
  const couriers = useApi(channelsApi.couriers)
  const compare = useAction(channelsApi.courierOffers)
  const book = useAction(channelsApi.bookCourier, { refreshes: REFRESH })
  const best = useAction(channelsApi.bookBestCourier, {
    refreshes: REFRESH,
    onDone: (made) =>
      toast('done', t('courier.booked_by', { name: made.courierName, amount: format.money(made.feeFils) })),
  })
  const params = { id: delivery.orderId }
  if (!(couriers.data ?? []).some((c) => c.active && c.usable)) return null
  const offers = compare.data?.offers ?? []
  const first = offers.find((o) => o.feeFils !== null)
  if (!compare.data) {
    return (
      <Button
        variant="secondary"
        size="lg"
        busy={compare.isPending}
        onClick={() => compare.mutate({ params }, { onError })}
      >
        {t('courier.compare')}
      </Button>
    )
  }
  return (
    <div className="grid w-full gap-2">
      {first && (
        <Button
          size="lg"
          busy={best.isPending}
          onClick={() => best.mutate({ params, body: { upToFils: first.feeFils ?? 0 } }, { onError })}
        >
          {t(`courier.by_rule.${compare.data.rule}`)}
        </Button>
      )}
      <ul className="grid gap-2">
        {offers.map((offer) => (
          <li key={offer.courierId} className="flex flex-wrap items-center justify-between gap-2">
            <bdi className="font-medium">{offer.name}</bdi>
            {offer.feeFils === null ? (
              <span className="text-sm text-ink-soft">{t(`courier.cannot.${offer.reason}`)}</span>
            ) : (
              <Button
                variant="secondary"
                size="lg"
                busy={book.isPending}
                onClick={() =>
                  book.mutate(
                    { params, body: { courierId: offer.courierId, feeFils: offer.feeFils ?? 0 } },
                    { onError },
                  )
                }
              >
                {t('courier.book', { amount: format.money(offer.feeFils), minutes: offer.etaMinutes ?? 0 })}
              </Button>
            )}
          </li>
        ))}
      </ul>
      <Button size="lg" variant="quiet" onClick={() => compare.reset()}>
        {t('common:cancel')}
      </Button>
    </div>
  )
}

/** Where the booked rider is, and what they left as proof. */
export function CourierState({ orderId, job }: { orderId: string; job: CourierJob }) {
  const t = useT('channels')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('channels')
  const { can } = useSession()
  const cancel = useAction(channelsApi.cancelCourier, { refreshes: REFRESH })
  return (
    <div className="grid gap-1 rounded-control bg-sunken p-2 text-sm">
      <p className="font-semibold">
        {job.courierName} · {t(`courier.state.${job.state}`)} · {format.money(job.costFils)}
      </p>
      {job.riderName && (
        <p>
          {job.riderName}
          {job.lat !== null && job.lng !== null && (
            <span className="num" dir="ltr">
              {' '}
              · {job.lat.toFixed(4)}, {job.lng.toFixed(4)}
            </span>
          )}
        </p>
      )}
      {job.proofReceivedBy && <p>{t('courier.proof', { name: job.proofReceivedBy })}</p>}
      {can('channels.dispatch') && (job.state === 'booked' || job.state === 'rider_assigned') && (
        <Button
          variant="secondary"
          busy={cancel.isPending}
          onClick={() =>
            cancel.mutate({ params: { id: orderId } }, { onError: (e) => toast('error', errorText(e)) })
          }
        >
          {t('courier.cancel')}
        </Button>
      )}
    </div>
  )
}
