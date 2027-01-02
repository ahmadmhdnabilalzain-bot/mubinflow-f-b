import { type CourierJob, channelsApi, type Delivery } from '@mubinflow/contracts'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, useErrorText, useToast } from '@/shared/ui'

const REFRESH = [channelsApi.deliveries, channelsApi.courierCosts]

/** Calls another company's rider for an order: the price first, then the booking. */
export function CallCourier({ delivery }: { delivery: Delivery }) {
  const t = useT('channels')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('channels')
  const onError = (e: unknown) => toast('error', errorText(e))
  const couriers = useApi(channelsApi.couriers)
  const [asked, setAsked] = useState<{ courierId: string; feeFils: number; etaMinutes: number } | null>(null)
  const quote = useAction(channelsApi.courierQuote)
  const book = useAction(channelsApi.bookCourier, { refreshes: REFRESH, onDone: () => setAsked(null) })
  const params = { id: delivery.orderId }
  return (
    <div className="flex flex-wrap gap-2">
      {asked ? (
        <>
          <Button
            size="lg"
            busy={book.isPending}
            onClick={() =>
              book.mutate(
                { params, body: { courierId: asked.courierId, feeFils: asked.feeFils } },
                { onError },
              )
            }
          >
            {t('courier.book', { amount: format.money(asked.feeFils), minutes: asked.etaMinutes })}
          </Button>
          <Button size="lg" variant="quiet" onClick={() => setAsked(null)}>
            {t('common:cancel')}
          </Button>
        </>
      ) : (
        (couriers.data ?? [])
          .filter((c) => c.active && c.usable)
          .map((c) => (
            <Button
              key={c.id}
              variant="secondary"
              onClick={() =>
                quote.mutate(
                  { params, body: { courierId: c.id } },
                  { onSuccess: (answer) => setAsked({ courierId: c.id, ...answer }), onError },
                )
              }
            >
              {t('courier.ask', { name: c.name })}
            </Button>
          ))
      )}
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
