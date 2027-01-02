import { type BookingVenue, type GuestBooking, reservationsApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { useParams } from 'react-router'
import { clock } from '@/features/reservations/common'
import { GuestParty, GuestShell } from '@/features/reservations/guest-shell'
import { GuestTimes } from '@/features/reservations/guest-times'
import { PayDeposit } from '@/features/reservations/pay-deposit'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  BrandArea,
  Button,
  ConfirmDialog,
  EmptyState,
  Loading,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

export default function MyBookingPage() {
  const t = useT('reservations')
  const { token = '' } = useParams()
  const booking = useApi(reservationsApi.myBooking, { params: { token } })
  return (
    <GuestShell>
      <h1 className="mb-4 text-2xl font-semibold">{t('guest.yours')}</h1>
      {booking.error ? (
        <EmptyState title={t('guest.no_booking')} />
      ) : booking.data ? (
        <Mine token={token} booking={booking.data} />
      ) : (
        <Loading />
      )}
    </GuestShell>
  )
}

function Mine({ token, booking }: { token: string; booking: GuestBooking }) {
  const t = useT('reservations')
  const format = useFormat()
  const errorText = useErrorText('reservations')
  const { lang } = useI18n()
  const [changing, setChanging] = useState(false)
  const [asking, setAsking] = useState(false)
  const venue = useApi(reservationsApi.venue, { params: { branchId: booking.branchId } })
  const refreshes = [reservationsApi.myBooking, reservationsApi.onlineTimes]
  const cancel = useAction(reservationsApi.myCancel, { refreshes, onDone: () => setAsking(false) })
  const v = venue.data
  return (
    <div className="grid gap-4">
      <BrandArea brand={v?.brand}>
        {v && (
          <p className="text-lg font-medium">
            <bdi>{lang === 'ar' ? (v.nameAr ?? v.name) : v.name}</bdi>
          </p>
        )}
        <p className="text-lg">
          {t('guest.summary', {
            date: format.date(booking.at),
            time: format.time(booking.at),
            count: booking.partySize,
          })}
        </p>
        <p>
          <bdi>{booking.name}</bdi>
        </p>
        {booking.status !== 'booked' && (
          <p role="status" className="font-medium">
            {t(booking.status === 'cancelled' ? 'guest.cancelled' : 'guest.over')}
          </p>
        )}
        {booking.depositFils > 0 && (
          <p className="font-medium" data-testid="deposit">
            {booking.depositPaidFils >= booking.depositFils
              ? t('guest.deposit_paid', { amount: format.money(booking.depositPaidFils) })
              : booking.status === 'booked'
                ? t('guest.deposit', { amount: format.money(booking.depositFils) })
                : booking.depositPaidFils > 0
                  ? t('guest.deposit_kept', { amount: format.money(booking.depositPaidFils) })
                  : null}
          </p>
        )}
        {booking.canPay && (
          <PayDeposit token={token} amountFils={booking.depositFils - booking.depositPaidFils} />
        )}
        {booking.noShowFeeFils > 0 && booking.status === 'booked' && (
          <p className="text-ink-soft">
            {t('guest.terms_fee', {
              amount: format.money(booking.noShowFeeFils),
              hours: booking.lateCancelHours ?? 0,
            })}
          </p>
        )}
        {booking.canChange && !changing && (
          <div className="grid gap-2">
            {booking.canMove && (
              <Button size="lg" onClick={() => setChanging(true)}>
                {t('guest.change')}
              </Button>
            )}
            <Button size="lg" variant="secondary" onClick={() => setAsking(true)}>
              {t('guest.cancel')}
            </Button>
          </div>
        )}
        {booking.canChange && changing && v && (
          <Change token={token} booking={booking} venue={v} onDone={() => setChanging(false)} />
        )}
        {!booking.canChange && booking.status === 'booked' && (
          <p>{v?.phone ? t('guest.call', { phone: v.phone }) : t('errors.too_late_online')}</p>
        )}
        {cancel.error && (
          <p role="alert" className="text-danger">
            {errorText(cancel.error)}
          </p>
        )}
        <ConfirmDialog
          open={asking}
          onClose={() => setAsking(false)}
          onConfirm={() => cancel.mutate({ params: { token } })}
          title={t('guest.cancel_title')}
          body={t('guest.cancel_body')}
          action={t('guest.cancel')}
          busy={cancel.isPending}
        />
      </BrandArea>
    </div>
  )
}

function Change({
  token,
  booking,
  venue,
  onDone,
}: {
  token: string
  booking: GuestBooking
  venue: BookingVenue
  onDone: () => void
}) {
  const t = useT('reservations')
  const errorText = useErrorText('reservations')
  const toast = useToast()
  const [party, setParty] = useState(booking.partySize)
  const [date, setDate] = useState(() =>
    new Date(Date.parse(booking.at) + 4 * 3_600_000).toISOString().slice(0, 10),
  )
  const [time, setTime] = useState(clock(booking.at))
  const save = useAction(reservationsApi.myChange, {
    refreshes: [reservationsApi.myBooking, reservationsApi.onlineTimes],
    onDone: () => {
      toast('done', t('guest.changed'))
      onDone()
    },
  })
  return (
    <div className="grid gap-5">
      <GuestParty value={party} min={venue.minParty} max={venue.maxParty} onChange={setParty} />
      <TextField
        label={t('date')}
        type="date"
        min={venue.firstDate}
        max={venue.lastDate}
        value={date}
        onChange={(e) => setDate(e.target.value || date)}
      />
      <GuestTimes
        branchId={booking.branchId}
        date={date}
        partySize={party}
        token={token}
        value={time}
        onChange={setTime}
      />
      {save.error && (
        <p role="alert" className="text-danger">
          {errorText(save.error)}
        </p>
      )}
      <Button
        size="lg"
        busy={save.isPending}
        onClick={() => save.mutate({ params: { token }, body: { date, time, partySize: party } })}
      >
        {t('guest.save')}
      </Button>
      <Button size="lg" variant="quiet" onClick={onDone}>
        {t('common:back')}
      </Button>
    </div>
  )
}
