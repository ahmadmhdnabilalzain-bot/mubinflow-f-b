import {
  type Allergen,
  type BookingVenue,
  CONSENT_WORDING,
  type GuestBooking,
  reservationsApi,
} from '@mubinflow/contracts'
import { useQueryClient } from '@tanstack/react-query'
import { CalendarPlus, MapPin } from 'lucide-react'
import { useState } from 'react'
import { useParams } from 'react-router'
import { AllergyChips } from '@/features/reservations/allergy-chips'
import { BookingCalendar } from '@/features/reservations/calendar'
import { calendarFile } from '@/features/reservations/calendar-file'
import { clock } from '@/features/reservations/common'
import { GuestParty, GuestShell } from '@/features/reservations/guest-shell'
import { GuestTimes } from '@/features/reservations/guest-times'
import { OrderAheadCard } from '@/features/reservations/order-ahead'
import { PayDeposit } from '@/features/reservations/pay-deposit'
import { PictureStrip } from '@/features/reservations/picture-strip'
import { PriceTerms } from '@/features/reservations/price-terms'
import { RequestNote } from '@/features/reservations/request-note'
import { type GuestPlanTable, TablePicker } from '@/features/reservations/table-picker'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  AddToWallet,
  BrandArea,
  Button,
  CheckboxField,
  ConfirmDialog,
  EmptyState,
  Loading,
  useErrorText,
  useToast,
} from '@/shared/ui'

export default function MyBookingPage() {
  const t = useT('reservations')
  const { token = '' } = useParams()
  // Somebody in a queue watches their place, and money on its way is watched until the payment company has it.
  const [watching, setWatching] = useState(false)
  const booking = useApi(reservationsApi.myBooking, {
    params: { token },
    ...(watching ? { every: 15_000 } : {}),
  })
  const waiting = booking.data?.status === 'waiting' || booking.data?.status === 'ready'
  // A request is watched until somebody answers it.
  const watched = waiting || booking.data?.refund?.state === 'sending' || !!booking.data?.confirmBy
  if (watched !== watching) setWatching(watched)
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
  const wallet = useApi(reservationsApi.myWallet, { params: { token }, enabled: booking.status === 'booked' })
  const refreshes = [reservationsApi.myBooking, reservationsApi.onlineTimes, reservationsApi.myWallet]
  const cancel = useAction(reservationsApi.myCancel, { refreshes, onDone: () => setAsking(false) })
  const queries = useQueryClient()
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
        {booking.tableNames.length > 0 && (
          <p className="font-medium" data-testid="my-table">
            {t('table_names', { names: booking.tableNames.join(t('list_comma')) })}
          </p>
        )}
        {booking.venueNote && (
          <p role="status" className="rounded-card border border-info bg-info-soft p-3">
            {t('guest.venue_says')} <bdi>{booking.venueNote}</bdi>
          </p>
        )}
        {booking.minSpendFils > 0 && booking.status === 'booked' && (
          <p>{t('price.minimum', { amount: format.money(booking.minSpendFils) })}</p>
        )}
        {booking.payBy && (
          <p className="font-medium text-warn">{t('guest.pay_by', { time: format.time(booking.payBy) })}</p>
        )}
        {(booking.needs.length > 0 || booking.highChairs > 0) && (
          <p data-testid="my-needs">
            {t('guest.noted', {
              list: [
                ...booking.needs.map((n) => t(`needs.${n}`)),
                ...(booking.highChairs > 0 ? [`${t('high_chairs')}: ${booking.highChairs}`] : []),
              ].join(t('list_comma')),
            })}
          </p>
        )}
        {booking.needs.includes('prayer_room') && v?.prayerRoom && (
          <p>{t('guest.prayer_room', { where: v.prayerRoom })}</p>
        )}
        {STILL_COMING.includes(booking.status) && (
          <Allergies key={booking.allergies.join()} token={token} saved={booking.allergies} />
        )}
        <PictureStrip pictures={booking.pictures} />
        {booking.status === 'booked' && (
          <div className="flex flex-wrap gap-2">
            {booking.mapUrl && (
              <a
                href={booking.mapUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-12 items-center gap-2 underline"
              >
                <MapPin className="size-4" aria-hidden />
                {t('guest.map')}
              </a>
            )}
            {v && (
              <Button
                variant="quiet"
                icon={<CalendarPlus className="size-4" aria-hidden />}
                onClick={() =>
                  saveCalendar(
                    booking,
                    t('guest.calendar_title', { venue: lang === 'ar' ? (v.nameAr ?? v.name) : v.name }),
                    v.address ?? undefined,
                  )
                }
              >
                {t('guest.calendar')}
              </Button>
            )}
          </div>
        )}
        {booking.status === 'booked' && <AddToWallet links={wallet.data} file="booking" />}
        {(booking.status === 'waiting' || booking.status === 'ready') && (
          <div
            role="status"
            data-testid="queue"
            className="grid gap-1 rounded-card border border-brand bg-brand-soft p-3"
          >
            {booking.status === 'ready' ? (
              <p className="text-lg font-semibold">{t('queue.ready')}</p>
            ) : (
              <>
                <p className="text-lg font-semibold">
                  {booking.waitAhead ? t('queue.ahead', { count: booking.waitAhead }) : t('queue.next')}
                </p>
                {booking.waitMinutes !== null && booking.waitMinutes > 0 && (
                  <p>{t('queue.minutes', { count: booking.waitMinutes })}</p>
                )}
              </>
            )}
          </div>
        )}
        {(booking.status === 'waiting' || booking.status === 'ready') && (
          <Button size="lg" variant="secondary" onClick={() => setAsking(true)}>
            {t('queue.leave')}
          </Button>
        )}
        {!['booked', 'waiting', 'ready'].includes(booking.status) && (
          <p role="status" className="font-medium">
            {t(booking.status === 'cancelled' ? 'guest.cancelled' : 'guest.over')}
          </p>
        )}
        <RequestNote booking={booking} />
        {booking.refund && (
          <p role="status" className="rounded-card border border-line bg-surface p-3" data-testid="refund">
            {t(`refund.${booking.refund.state}`, {
              amount: format.money(booking.refund.fils),
              date: booking.refund.sentAt ? format.date(booking.refund.sentAt) : '',
            })}
          </p>
        )}
        {(booking.depositFils > 0 || booking.depositPaidFils > 0) && (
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
        {booking.depositUsedFils > 0 && (
          <p>{t('guest.deposit_used', { amount: format.money(booking.depositUsedFils) })}</p>
        )}
        {booking.depositBackFils > 0 && (
          <p className="font-semibold">
            {t('guest.deposit_back', { amount: format.money(booking.depositBackFils) })}
          </p>
        )}
        {booking.canPay && (
          <PayDeposit token={token} amountFils={booking.depositFils - booking.depositPaidFils} />
        )}
        {booking.canOrderAhead && booking.status === 'booked' && <OrderAheadCard token={token} />}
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
          onConfirm={() =>
            cancel.mutate(
              {
                params: { token },
                body: {
                  keptFils: booking.cancelKeptFils,
                  backFils: booking.cancelBackFils,
                  aheadBackFils: booking.aheadBackFils,
                },
              },
              // Refused because the figures moved: read them again, the dialog stays open with the new ones.
              { onError: () => void queries.invalidateQueries() },
            )
          }
          title={t(booking.status === 'booked' ? 'guest.cancel_title' : 'queue.leave')}
          body={`${
            booking.aheadFils > 0
              ? `${t(booking.aheadBackFils > 0 ? 'ahead.cancel_back' : 'ahead.cancel_kept', {
                  amount: format.money(booking.aheadFils),
                })} `
              : ''
          }${
            booking.depositPaidFils > 0
              ? `${t('guest.cancel_body')} ${t(
                  booking.cancelKeptFils > 0 ? 'guest.cancel_kept' : 'guest.cancel_back',
                  {
                    kept: format.money(booking.cancelKeptFils),
                    back: format.money(booking.cancelBackFils),
                  },
                )}`
              : t('guest.cancel_body')
          }`}
          action={t(booking.status === 'booked' ? 'guest.cancel' : 'queue.leave')}
          busy={cancel.isPending}
        >
          {cancel.error && (
            <p role="alert" className="text-danger">
              {errorText(cancel.error)}
            </p>
          )}
        </ConfirmDialog>
      </BrandArea>
    </div>
  )
}

const STILL_COMING = ['booked', 'arrived', 'seated']

/** What the venue has been told not to serve this party, which the guest can put right at any time. */
function Allergies({ token, saved }: { token: string; saved: Allergen[] }) {
  const t = useT('reservations')
  const errorText = useErrorText('reservations')
  const toast = useToast()
  const [value, setValue] = useState(saved)
  const { lang } = useI18n()
  const [agreed, setAgreed] = useState(false)
  const save = useAction(reservationsApi.myAllergies, {
    refreshes: [reservationsApi.myBooking],
    onDone: () => toast('done', t('guest.allergies_saved')),
  })
  const changed = [...value].sort().join() !== [...saved].sort().join()
  return (
    <div className="grid gap-2" data-testid="allergies">
      <AllergyChips legend={t('guest.allergies')} value={value} onChange={setValue} />
      <p className="text-sm text-ink-soft">{t('guest.allergies_hint')}</p>
      {save.error && (
        <p role="alert" className="text-danger">
          {errorText(save.error)}
        </p>
      )}
      {changed && value.length > 0 && (
        <CheckboxField label={CONSENT_WORDING.allergy[lang]} checked={agreed} onChange={setAgreed} />
      )}
      {changed && (
        <Button
          size="lg"
          busy={save.isPending}
          disabled={value.length > 0 && !agreed}
          onClick={() =>
            save.mutate({
              params: { token },
              body: { allergies: value, ...(value.length ? { allergyConsent: true as const } : {}) },
            })
          }
        >
          {t('guest.allergies_save')}
        </Button>
      )}
    </div>
  )
}

function saveCalendar(booking: GuestBooking, title: string, location: string | undefined) {
  const file = calendarFile(
    {
      uid: `${booking.at}-${booking.branchId}@mubinflow`,
      title,
      start: booking.at,
      durationMinutes: booking.durationMinutes,
      location,
      url: window.location.href,
    },
    Date.now(),
  )
  const address = URL.createObjectURL(new Blob([file], { type: 'text/calendar;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = address
  link.download = 'booking.ics'
  link.click()
  URL.revokeObjectURL(address)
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
  const [table, setTable] = useState<GuestPlanTable | null>(null)
  const [oldEnough, setOldEnough] = useState(false)
  const save = useAction(reservationsApi.myChange, {
    refreshes: [reservationsApi.myBooking, reservationsApi.onlineTimes],
    onDone: () => {
      toast('done', t('guest.changed'))
      onDone()
    },
  })
  return (
    <div className="grid gap-5">
      <GuestParty
        value={party}
        min={venue.minParty}
        max={venue.maxParty}
        onChange={(n) => {
          setParty(n)
          setTable(null)
        }}
      />
      <BookingCalendar
        branchId={booking.branchId}
        partySize={party}
        token={token}
        value={date}
        onChange={(day) => {
          setDate(day)
          setTable(null)
        }}
      />
      <GuestTimes
        branchId={booking.branchId}
        date={date}
        partySize={party}
        token={token}
        value={time}
        onChange={(next) => {
          if (next !== time) setTable(null)
          setTime(next)
        }}
      />
      {venue.pickTable && time && (
        <>
          <h3 className="font-semibold">{t('plan.move')}</h3>
          {table && (
            <p role="status" data-testid="held">
              {t('plan.chosen', { name: table.name })}
            </p>
          )}
          <TablePicker
            key={`${date} ${time} ${party}`}
            branchId={booking.branchId}
            date={date}
            time={time}
            partySize={party}
            token={token}
            takenId={table?.id}
            onTake={(next) => {
              setTable(next)
              setOldEnough(false)
            }}
          />
          {table?.price && <PriceTerms price={table.price} />}
          {table?.ageAsk && (
            <CheckboxField
              label={t('guest.old_enough', { age: table.ageAsk })}
              checked={oldEnough}
              onChange={setOldEnough}
            />
          )}
        </>
      )}
      {save.error && (
        <p role="alert" className="text-danger">
          {errorText(save.error)}
        </p>
      )}
      <Button
        size="lg"
        busy={save.isPending}
        onClick={() =>
          save.mutate({
            params: { token },
            body: {
              date,
              time,
              partySize: party,
              ...(table ? { tableId: table.id } : {}),
              ...(table?.ageAsk && oldEnough ? { confirmedAge: table.ageAsk } : {}),
            },
          })
        }
      >
        {t('guest.save')}
      </Button>
      <Button size="lg" variant="quiet" onClick={onDone}>
        {t('common:back')}
      </Button>
    </div>
  )
}
