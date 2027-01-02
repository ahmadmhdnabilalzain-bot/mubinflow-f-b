import {
  type Allergen,
  type BookingVenue,
  CONSENT_WORDING,
  OnlineBookInput,
  reservationsApi,
} from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { type FormEvent, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { AllergyChips } from '@/features/reservations/allergy-chips'
import { GuestParty, GuestShell } from '@/features/reservations/guest-shell'
import { GuestTimes } from '@/features/reservations/guest-times'
import { PayDeposit } from '@/features/reservations/pay-deposit'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { keepOpenable, nameTheApp } from '@/shared/lib/guest-app'
import { BrandArea, Button, CheckboxField, EmptyState, Loading, TextField, useErrorText } from '@/shared/ui'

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
        {v.online ? (
          <BookForm branchId={branchId} venue={v} />
        ) : (
          <EmptyState title={t('guest.closed')} body={v.phone ? t('guest.call', { phone: v.phone }) : ''} />
        )}
      </BrandArea>
    </GuestShell>
  )
}

function BookForm({ branchId, venue }: { branchId: string; venue: BookingVenue }) {
  const t = useT('reservations')
  const format = useFormat()
  const errorText = useErrorText('reservations')
  const { lang } = useI18n()
  const [party, setParty] = useState(Math.max(venue.minParty, Math.min(2, venue.maxParty)))
  const [date, setDate] = useState(venue.firstDate)
  const [time, setTime] = useState('')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [consent, setConsent] = useState(false)
  const [allergies, setAllergies] = useState<Allergen[]>([])
  const [healthConsent, setHealthConsent] = useState(false)
  const [requestKey] = useState(newId)
  const [problem, setProblem] = useState<string>()
  const book = useAction(reservationsApi.onlineBook, { refreshes: [reservationsApi.onlineTimes] })
  if (book.data) {
    const { booking, token } = book.data
    return (
      <div className="grid gap-4" role="status">
        <h2 className="text-xl font-semibold">{t('guest.done')}</h2>
        <p className="text-lg">
          {t('guest.summary', {
            date: format.date(booking.at),
            time: format.time(booking.at),
            count: booking.partySize,
          })}
        </p>
        {booking.depositFils > 0 && (
          <p>{t('guest.deposit', { amount: format.money(booking.depositFils) })}</p>
        )}
        {booking.canPay && (
          <PayDeposit token={token} amountFils={booking.depositFils - booking.depositPaidFils} />
        )}
        {booking.noShowFeeFils > 0 && (
          <p>{t('guest.fee', { amount: format.money(booking.noShowFeeFils) })}</p>
        )}
        <p className="text-ink-soft">{t('guest.keep_link')}</p>
        <Link to={`/book/manage/${token}`} className="inline-flex min-h-12 items-center underline">
          {t('guest.manage')}
        </Link>
      </div>
    )
  }
  const rule = venue.deposits.filter((d) => party >= d.minParty).sort((a, b) => b.minParty - a.minParty)[0]
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const body = OnlineBookInput.safeParse({
      date,
      time,
      partySize: party,
      name,
      phone,
      language: lang,
      allergies,
      healthConsent: allergies.length > 0 && healthConsent,
      marketingConsent: consent,
      requestKey,
    })
    const wrong = body.success ? null : body.error.issues[0]?.path[0]
    setProblem(
      body.success
        ? undefined
        : t(wrong === 'time' ? 'check.time' : wrong === 'phone' ? 'check.phone' : 'check.name'),
    )
    if (body.success && allergies.length > 0 && !healthConsent) {
      setProblem(t('errors.health_consent_needed'))
      return
    }
    if (body.success) book.mutate({ body: body.data, params: { branchId } })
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
          book.reset()
        }}
      />
      <TextField
        label={t('date')}
        type="date"
        min={venue.firstDate}
        max={venue.lastDate}
        value={date}
        onChange={(e) => {
          setDate(e.target.value || venue.firstDate)
          setTime('')
          book.reset()
        }}
      />
      <GuestTimes branchId={branchId} date={date} partySize={party} value={time} onChange={setTime} />
      <TextField
        label={t('name')}
        autoComplete="name"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <TextField
        label={t('phone')}
        type="tel"
        dir="ltr"
        autoComplete="tel"
        value={phone}
        onChange={(e) => setPhone(e.target.value)}
      />
      <div className="grid gap-2">
        <AllergyChips legend={t('guest.allergies')} value={allergies} onChange={setAllergies} />
        <p className="text-sm text-ink-soft">{t('guest.allergies_hint')}</p>
        {allergies.length > 0 && (
          <CheckboxField
            label={CONSENT_WORDING.allergy[lang]}
            checked={healthConsent}
            onChange={setHealthConsent}
          />
        )}
      </div>
      {venue.minimumChargeFils !== null && venue.minimumChargeFils > 0 && (
        <p className="rounded-card border border-line bg-surface p-3">
          {t('guest.minimum', { amount: format.money(venue.minimumChargeFils) })}
        </p>
      )}
      {rule && (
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
      <CheckboxField label={t('guest.consent')} checked={consent} onChange={setConsent} />
      {(problem || book.error) && (
        <p role="alert" className="text-danger">
          {problem ?? errorText(book.error)}
        </p>
      )}
      <Button type="submit" size="lg" busy={book.isPending}>
        {t('guest.book')}
      </Button>
      {venue.phone && (
        <p className="text-center text-sm text-ink-soft">{t('guest.call', { phone: venue.phone })}</p>
      )}
    </form>
  )
}
