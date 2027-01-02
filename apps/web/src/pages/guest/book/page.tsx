import {
  type Allergen,
  type BookingVenue,
  CONSENT_WORDING,
  type GuestBooking,
  type GuestNeed,
  type Occasion,
  OnlineBookInput,
  privateRequestApi,
  reservationsApi,
} from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { MessageCircle } from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { rememberBooking, useGuestDetails } from '@/entities/guest-visit'
import { signedInGuest } from '@/entities/guest-visit/prefill'
import { AllergyChips } from '@/features/reservations/allergy-chips'
import { BookingCalendar } from '@/features/reservations/calendar'
import { BookingExtras, keepPicks, keptPicks, type Picks } from '@/features/reservations/extras'
import { GuestParty, GuestShell } from '@/features/reservations/guest-shell'
import { GuestTimes } from '@/features/reservations/guest-times'
import { NeedsChips } from '@/features/reservations/needs-fields'
import { PayDeposit } from '@/features/reservations/pay-deposit'
import { PriceTerms } from '@/features/reservations/price-terms'
import { RequestNote } from '@/features/reservations/request-note'
import { HeldNote, useTableHold } from '@/features/reservations/table-hold'
import { TablePicker } from '@/features/reservations/table-picker'
import { TellMe } from '@/features/reservations/tell-me'
import { ApiError, useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { keepOpenable, nameTheApp } from '@/shared/lib/guest-app'
import {
  BrandArea,
  Button,
  CheckboxField,
  EmptyState,
  Loading,
  SelectField,
  TextField,
  useErrorText,
} from '@/shared/ui'

export default function BookPage() {
  const t = useT('reservations')
  const { branchId = '' } = useParams()
  const { lang } = useI18n()
  const venue = useApi(reservationsApi.venue, { params: { branchId } })
  // The booking page belongs to the venue's app, beside its shop.
  useEffect(() => nameTheApp(branchId, lang), [branchId, lang])
  useEffect(() => void keepOpenable('/book/', import.meta.env.PROD), [])
  if (venue.error) {
    return (
      <GuestShell>
        <h1 className="sr-only">{t('guest.title')}</h1>
        <EmptyState title={t('guest.no_page')} />
      </GuestShell>
    )
  }
  if (!venue.data) {
    return (
      <GuestShell>
        <Loading />
      </GuestShell>
    )
  }
  const v = venue.data
  const pick = (en: string | null, ar: string | null) => (lang === 'ar' ? (ar ?? en) : en)
  return (
    <GuestShell>
      <BrandArea brand={v.brand}>
        <h1 className="text-2xl font-semibold">
          <bdi>{pick(v.name, v.nameAr)}</bdi>
        </h1>
        <p className="mb-6 text-ink-soft">
          <bdi>
            {[pick(v.branchName, v.branchNameAr), pick(v.address, v.addressAr)].filter(Boolean).join(' · ')}
          </bdi>
        </p>
        <PrivateLink branchId={branchId} />
        {v.waitlist && (
          <Link
            to={`/book/${branchId}/wait`}
            className="mb-4 inline-flex min-h-12 w-full items-center justify-center rounded-control border border-brand font-medium"
          >
            {t('queue.now')}
          </Link>
        )}
        {v.online ? (
          <BookForm branchId={branchId} venue={v} />
        ) : (
          <EmptyState title={t('guest.closed')} body={v.phone ? t('guest.call', { phone: v.phone }) : ''} />
        )}
      </BrandArea>
    </GuestShell>
  )
}

const storedKey = (branchId: string) => `mf.guest.booking:${branchId}`

/**
 * One key per booking, kept until the venue has answered: sent again after the answer got lost, also from a page
 * loaded anew, it is the same booking and not a second one.
 */
function unansweredKey(branchId: string): string {
  const key = sessionStorage.getItem(storedKey(branchId)) ?? newId()
  sessionStorage.setItem(storedKey(branchId), key)
  return key
}

function BookForm({ branchId, venue }: { branchId: string; venue: BookingVenue }) {
  const t = useT('reservations')
  const format = useFormat()
  const errorText = useErrorText('reservations')
  const { lang } = useI18n()
  const [asked] = useSearchParams()
  const [party, setParty] = useState(() => {
    const wanted = Number(asked.get('party')) || Math.min(2, venue.maxParty)
    return Math.max(venue.minParty, Math.min(wanted, venue.maxParty))
  })
  const [date, setDate] = useState(() => {
    const day = asked.get('date') ?? ''
    return day >= venue.firstDate && day <= venue.lastDate ? day : venue.firstDate
  })
  const [time, setTime] = useState(() => asked.get('time') ?? '')
  // A guest this browser knows does not type their name and mobile again.
  const known = useGuestDetails()
  const [form, setForm] = useState({ name: known?.name ?? '', phone: known?.phone ?? '' })
  const [consent, setConsent] = useState(false)
  const [oldEnough, setOldEnough] = useState(false)
  const [allergies, setAllergies] = useState<Allergen[]>([])
  const [allergyConsent, setAllergyConsent] = useState(false)
  const [needs, setNeeds] = useState<GuestNeed[]>(() => known?.needs ?? [])
  const [highChairs, setHighChairs] = useState(0)
  const [requestKey] = useState(() => unansweredKey(branchId))
  // Signed in: allergies said once are already ticked, with the yes given for keeping them.
  useEffect(() => {
    signedInGuest(branchId).then((guest) => {
      if (!guest) return
      setForm((f) => ({ name: f.name || guest.name, phone: f.phone || guest.phone }))
      setNeeds((mine) => (mine.length ? mine : guest.needs))
      if (guest.allergies.length === 0) return
      setAllergies((mine) => (mine.length ? mine : guest.allergies))
      setAllergyConsent(true)
    })
  }, [branchId])
  // Asked only when the venue's rules say so: the server answers a booking with "enter the code".
  const [code, setCode] = useState<string>()
  const sendCode = useAction(reservationsApi.onlinePhoneCode)
  const [problem, setProblem] = useState<string>()
  const held = useTableHold(branchId)
  const plan = useApi(reservationsApi.onlinePlan, {
    params: { branchId },
    query: { date, time, partySize: party, ...(held.key ? { holdKey: held.key } : {}) },
    enabled: time !== '',
    keepPrevious: true,
  })
  const [picks, setPicks] = useState<Picks>({})
  const [occasion, setOccasion] = useState<Occasion | ''>('')
  const book = useAction(reservationsApi.onlineBook, {
    refreshes: [reservationsApi.onlineTimes, reservationsApi.onlinePlan, reservationsApi.onlineDays],
    // So that the guest's own page lists it, and the next booking is filled in.
    onDone: ({ token }) => {
      rememberBooking(branchId, token, { ...form, needs })
      keepPicks(token, picks)
    },
  })
  /** Another day, time or party: the table picked for the old one is let be. */
  const changed = () => {
    held.forget()
    setOldEnough(false)
    book.reset()
  }
  if (book.data) return <Booked booking={book.data.booking} token={book.data.token} />

  const age = held.table ? held.table.ageAsk : (plan.data?.anyTable.ageAsk ?? null)
  const price = held.table ? held.table.price : (plan.data?.anyTable.price ?? null)
  const rule = venue.deposits.filter((d) => party >= d.minParty).sort((a, b) => b.minParty - a.minParty)[0]
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const body = OnlineBookInput.safeParse({
      date,
      time,
      partySize: party,
      name: form.name,
      phone: form.phone,
      language: lang,
      allergies,
      needs,
      highChairs,
      ...(allergies.length > 0 && allergyConsent ? { allergyConsent: true as const } : {}),
      marketingConsent: consent,
      requestKey,
      ...(code?.trim() ? { phoneCode: code.trim() } : {}),
      ...(occasion ? { occasion } : {}),
      ...(held.table ? { tableId: held.table.id } : {}),
      ...(held.key ? { holdKey: held.key } : {}),
      ...(age && oldEnough ? { confirmedAge: age } : {}),
    })
    const wrong = body.success ? null : body.error.issues[0]?.path[0]
    const unready = !body.success
      ? t(wrong === 'time' ? 'check.time' : wrong === 'phone' ? 'check.phone' : 'check.name')
      : age && !oldEnough
        ? t('errors.age_needed', { age })
        : allergies.length > 0 && !allergyConsent
          ? t('errors.allergy_consent_needed')
          : undefined
    setProblem(unready)
    if (body.success && !unready) {
      book.mutate(
        { body: body.data, params: { branchId } },
        {
          onSuccess: () => sessionStorage.removeItem(storedKey(branchId)),
          onError: (error) => {
            if (!(error instanceof ApiError && error.code === 'phone_code_needed')) return
            setCode('')
            sendCode.mutate({ params: { branchId }, body: { phone: form.phone, language: lang } })
          },
        },
      )
    }
  }
  return (
    <form onSubmit={submit} className="grid gap-5">
      <GuestParty
        value={party}
        min={venue.minParty}
        max={venue.maxParty}
        onChange={(n) => {
          setParty(n)
          setTime('')
          changed()
        }}
      />
      <BookingCalendar
        branchId={branchId}
        partySize={party}
        value={date}
        onChange={(day) => {
          setDate(day)
          setTime('')
          changed()
        }}
      />
      <GuestTimes
        branchId={branchId}
        date={date}
        partySize={party}
        value={time}
        onChange={(next) => {
          // The time just booked leaves the list: our own booking, not a change of mind. Reset now, its answer is lost.
          if (!next && book.isPending) return
          if (next !== time) changed()
          setTime(next)
        }}
      />
      {venue.tellWhenFree && (
        <TellMe key={`${date} ${party}`} branchId={branchId} date={date} party={party} known={form} />
      )}
      {venue.pickTable && time && (
        <section aria-labelledby="choose-table" className="grid gap-3">
          <h2 id="choose-table" className="text-lg font-semibold">
            {t('plan.choose')}
          </h2>
          <p className="text-sm text-ink-soft">{t('plan.or_any')}</p>
          <HeldNote held={held} />
          <TablePicker
            key={`${date} ${time} ${party}`}
            branchId={branchId}
            date={date}
            time={time}
            partySize={party}
            holdKey={held.key}
            takenId={held.table?.id}
            busy={held.busy}
            onTake={(table) => void held.take({ date, time, partySize: party }, table)}
          />
        </section>
      )}
      <TextField
        label={t('name')}
        autoComplete="name"
        value={form.name}
        onChange={(e) => setForm({ ...form, name: e.target.value })}
      />
      <TextField
        label={t('phone')}
        type="tel"
        dir="ltr"
        autoComplete="tel"
        value={form.phone}
        onChange={(e) => setForm({ ...form, phone: e.target.value })}
      />
      {code !== undefined && (
        <div className="grid gap-2 rounded-card border border-line bg-surface p-3">
          <TextField
            label={t('guest.code')}
            hint={t('guest.code_hint')}
            dir="ltr"
            inputMode="numeric"
            autoComplete="one-time-code"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
          />
          <Button
            type="button"
            variant="quiet"
            busy={sendCode.isPending}
            onClick={() =>
              sendCode.mutate({ params: { branchId }, body: { phone: form.phone, language: lang } })
            }
          >
            {t('guest.code_again')}
          </Button>
          {sendCode.error && (
            <p role="alert" className="text-danger">
              {errorText(sendCode.error)}
            </p>
          )}
        </div>
      )}
      <div className="grid gap-2">
        <AllergyChips legend={t('guest.allergies')} value={allergies} onChange={setAllergies} />
        <p className="text-sm text-ink-soft">{t('guest.allergies_hint')}</p>
        {allergies.length > 0 && (
          <CheckboxField
            label={CONSENT_WORDING.allergy[lang]}
            checked={allergyConsent}
            onChange={setAllergyConsent}
          />
        )}
      </div>
      <div className="grid gap-3">
        <NeedsChips value={needs} onChange={setNeeds} prayerRoom={venue.prayerRoom !== null} />
        <SelectField
          label={t('high_chairs')}
          value={String(highChairs)}
          onChange={(e) => setHighChairs(Number(e.target.value))}
          options={[0, 1, 2, 3, 4].map((n) => ({ value: String(n), label: String(n) }))}
        />
        {venue.prayerRoom && (
          <p className="text-sm text-ink-soft">{t('guest.prayer_room', { where: venue.prayerRoom })}</p>
        )}
        <p className="text-sm text-ink-soft">{t('guest.needs_hint')}</p>
      </div>
      {venue.minimumChargeFils !== null && venue.minimumChargeFils > 0 && (
        <p className="rounded-card border border-line bg-surface p-3">
          {t('guest.minimum', { amount: format.money(venue.minimumChargeFils) })}
        </p>
      )}
      {venue.occasions.length > 0 && (
        <SelectField
          label={t('guest.occasion')}
          value={occasion}
          onChange={(e) => setOccasion(e.target.value as Occasion | '')}
          options={[
            { value: '', label: t('occasion.none') },
            ...venue.occasions.map((o) => ({ value: o, label: t(`occasion.${o}`) })),
          ]}
        />
      )}
      {venue.extras.length > 0 && <BookingExtras extras={venue.extras} picks={picks} onChange={setPicks} />}
      {venue.pricedByTable
        ? price && <PriceTerms price={price} />
        : rule && (
            <p className="rounded-card border border-line bg-surface p-3" data-testid="deposit-terms">
              {rule.depositPerGuestFils > 0 &&
                `${t('guest.terms_deposit', { amount: format.money(rule.depositPerGuestFils * party) })} `}
              {rule.noShowFeePerGuestFils > 0 &&
                t('guest.terms_fee', {
                  amount: format.money(rule.noShowFeePerGuestFils * party),
                  hours: rule.lateCancelHours,
                })}
            </p>
          )}
      {age && (
        <CheckboxField label={t('guest.old_enough', { age })} checked={oldEnough} onChange={setOldEnough} />
      )}
      <CheckboxField label={t('guest.consent')} checked={consent} onChange={setConsent} />
      {(problem || book.error) && (
        <p role="alert" className="text-danger">
          {problem ?? errorText(book.error)}
        </p>
      )}
      <Button type="submit" size="lg" busy={book.isPending}>
        {held.table ? t('guest.book_table', { name: held.table.name }) : t('guest.book')}
      </Button>
      {venue.whatsapp && (
        <a
          href={`https://wa.me/${venue.whatsapp}`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex min-h-12 items-center justify-center gap-2 rounded-control border border-line font-medium"
        >
          <MessageCircle className="size-5" aria-hidden />
          {t('guest.whatsapp')}
        </a>
      )}
      {venue.phone && (
        <p className="text-center text-sm text-ink-soft">{t('guest.call', { phone: venue.phone })}</p>
      )}
    </form>
  )
}

function Booked({ booking, token }: { booking: GuestBooking; token: string }) {
  const t = useT('reservations')
  const format = useFormat()
  return (
    <div className="grid gap-4" role="status">
      <h2 className="text-xl font-semibold">{t(booking.confirmBy ? 'request.sent' : 'guest.done')}</h2>
      <RequestNote booking={booking} />
      <p className="text-lg">
        {t('guest.summary', {
          date: format.date(booking.at),
          time: format.time(booking.at),
          count: booking.partySize,
        })}
      </p>
      {booking.tableNames.length > 0 && (
        <p>{t('table_names', { names: booking.tableNames.join(t('list_comma')) })}</p>
      )}
      {booking.minSpendFils > 0 && (
        <p>{t('price.minimum', { amount: format.money(booking.minSpendFils) })}</p>
      )}
      {booking.depositFils > 0 && <p>{t('guest.deposit', { amount: format.money(booking.depositFils) })}</p>}
      {booking.payBy && (
        <p className="font-medium text-warn">{t('guest.pay_by', { time: format.time(booking.payBy) })}</p>
      )}
      {booking.canPay && (
        <PayDeposit token={token} amountFils={booking.depositFils - booking.depositPaidFils} />
      )}
      {booking.noShowFeeFils > 0 && <p>{t('guest.fee', { amount: format.money(booking.noShowFeeFils) })}</p>}
      <p className="text-ink-soft">{t('guest.keep_link')}</p>
      <Link to={`/book/manage/${token}`} className="inline-flex min-h-12 items-center underline">
        {t(Object.values(keptPicks(token)).some((qty) => qty > 0) ? 'guest.add_extras' : 'guest.manage')}
      </Link>
    </div>
  )
}

/** Shown only where the venue takes requests for a room or the whole place. */
function PrivateLink({ branchId }: { branchId: string }) {
  const t = useT('reservations')
  const page = useApi(privateRequestApi.page, { params: { branchId } })
  if (!page.data?.open) return null
  return (
    <Link
      to={`/events/${branchId}`}
      className="mb-4 inline-flex min-h-12 w-full items-center justify-center rounded-control border border-line font-medium"
    >
      {t('guest.private')}
    </Link>
  )
}
