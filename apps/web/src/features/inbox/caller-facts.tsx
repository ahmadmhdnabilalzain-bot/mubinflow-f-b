import { type BookingBrief, type Caller, orderingApi, reservationsApi } from '@mubinflow/contracts'
import { CalendarPlus, ShoppingBag } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useSession } from '@/entities/session'
import { Names, Needs } from '@/features/guests/parts'
import { BookingDialog } from '@/features/reservations/booking-dialog'
import { clock } from '@/features/reservations/common'
import { ReservationDialog } from '@/features/reservations/reservation-dialog'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Badge, Button, useErrorText, useToast } from '@/shared/ui'

/** Everything a host wants before saying hello, and the few things they may do next. */
export function CallerFacts({ caller }: { caller: Caller }) {
  const t = useT('inbox')
  const format = useFormat()
  const { can } = useSession()
  const navigate = useNavigate()
  const toast = useToast()
  const errorText = useErrorText('ordering')
  const order = useAction(orderingApi.openOrder)
  const attach = useAction(orderingApi.attachGuest)
  /** A phone order in the caller's name, with the guest on it so that their allergies apply. */
  const takeOrder = async () => {
    try {
      const made = await order.mutateAsync({
        body: { channel: 'phone', phone: caller.phone, customerName: caller.name },
      })
      if (caller.guest && can('guests.find')) {
        await attach.mutateAsync({ params: { id: made.id }, body: { guestId: caller.guest.id } })
      }
      navigate(`/pos/order/${made.id}`)
    } catch (error) {
      toast('error', errorText(error))
    }
  }
  const [booking, setBooking] = useState(false)
  const [opened, setOpened] = useState<BookingBrief | null>(null)
  // The venue's business day, which after midnight is still yesterday's date.
  const day = useApi(reservationsApi.day, { query: {}, enabled: can('reservations.view') })
  const { guest } = caller
  const bookings = [...caller.today, ...caller.next]
  // What the bookings still to come say, whoever may see the profile: the host asked for it to keep the party safe.
  const booked = [...new Set(bookings.filter((b) => b.status !== 'cancelled').flatMap((b) => b.allergies))]
  return (
    <div className="grid gap-3">
      {guest && (
        <div className="flex flex-wrap gap-1.5">
          {guest.vip && <Badge tone="info">{t('vip')}</Badge>}
          {guest.blocked && <Badge tone="danger">{t('blocked')}</Badge>}
          <Badge>{t('visits', { count: guest.visits })}</Badge>
        </div>
      )}
      {guest && caller.seesAllergies && guest.allergies.length > 0 && (
        <div className="grid gap-1">
          <p className="text-sm font-semibold text-danger">{t('allergies')}</p>
          <Needs allergies={guest.allergies} avoids={[]} />
        </div>
      )}
      {guest && guest.avoids.length > 0 && <Needs allergies={[]} avoids={guest.avoids} />}
      {booked.length > 0 && (
        <div>
          <p className="text-sm font-semibold text-danger">{t('booking_allergies')}</p>
          <Needs allergies={booked.map((allergen) => ({ allergen, note: null }))} avoids={[]} />
        </div>
      )}
      {guest?.note && <p className="rounded-control bg-sunken px-3 py-2 text-sm">{guest.note}</p>}
      {guest && guest.usual.length > 0 && (
        <p className="text-sm">
          <span className="text-ink-soft">{t('usual')} </span>
          <Names items={guest.usual} />
        </p>
      )}
      {bookings.length > 0 && (
        <ul className="grid gap-1.5" aria-label={t('bookings')}>
          {bookings.map((b) => (
            <li key={b.reservationId}>
              <button
                type="button"
                disabled={!can('reservations.view')}
                onClick={() => setOpened(b)}
                className="flex min-h-14 w-full items-center justify-between gap-2 rounded-control border border-line px-3 text-start hover:bg-sunken"
              >
                <span className="font-medium">
                  {caller.today.includes(b) ? t('today') : format.date(b.businessDay)}{' '}
                  <span className="num">{clock(b.at)}</span>
                </span>
                <span className="text-sm text-ink-soft">
                  {t('people', { count: b.partySize })}
                  {b.status !== 'booked' && ` · ${t(`booking.${b.status}`)}`}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {caller.past.length > 0 && (
        <div className="grid gap-1 text-sm">
          <p className="font-medium">{t('last_visits')}</p>
          {caller.past.map((v) => (
            <p key={v.at} className="text-ink-soft">
              {format.date(v.at)}: <Names items={v.items} />
            </p>
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {can('reservations.manage') && day.data && (
          <Button
            size="lg"
            icon={<CalendarPlus className="size-5" aria-hidden />}
            onClick={() => setBooking(true)}
          >
            {t('book')}
          </Button>
        )}
        {can('ordering.take_orders') && (
          <Button
            size="lg"
            variant="secondary"
            busy={order.isPending || attach.isPending}
            icon={<ShoppingBag className="size-5" aria-hidden />}
            onClick={takeOrder}
          >
            {t('take_order')}
          </Button>
        )}
        {can('guests.view') && guest && (
          <Link
            to={`/guests/${guest.id}`}
            className="grid min-h-14 place-items-center px-2 text-brand underline"
          >
            {t('profile')}
          </Link>
        )}
      </div>
      {booking && (
        <BookingDialog
          date={day.data?.today ?? ''}
          initial={{ name: caller.name ?? '', phone: caller.phone }}
          onClose={() => setBooking(false)}
        />
      )}
      {opened && <OpenBooking brief={opened} onClose={() => setOpened(null)} />}
    </div>
  )
}

/** The booking as the host's screen knows it, to change or cancel. */
function OpenBooking({ brief, onClose }: { brief: BookingBrief; onClose: () => void }) {
  const day = useApi(reservationsApi.day, { query: { date: brief.businessDay }, live: ['reservations'] })
  const found = day.data?.reservations.find((r) => r.id === brief.reservationId)
  return found ? <ReservationDialog reservation={found} late={false} onClose={onClose} /> : null
}
