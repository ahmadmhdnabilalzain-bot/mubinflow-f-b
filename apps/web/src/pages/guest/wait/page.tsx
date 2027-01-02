import { type Allergen, type BookingVenue, CONSENT_WORDING, reservationsApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { type FormEvent, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { rememberBooking, useGuestDetails } from '@/entities/guest-visit'
import { AllergyChips } from '@/features/reservations/allergy-chips'
import { GuestParty, GuestShell } from '@/features/reservations/guest-shell'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { BrandArea, Button, CheckboxField, EmptyState, Loading, TextField, useErrorText } from '@/shared/ui'

/** What a guest at the door opens by scanning the venue's queue code. */
export default function WaitPage() {
  const t = useT('reservations')
  const { branchId = '' } = useParams()
  const { lang } = useI18n()
  const venue = useApi(reservationsApi.venue, { params: { branchId } })
  if (venue.error) {
    return (
      <GuestShell>
        <h1 className="sr-only">{t('queue.title')}</h1>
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
  return (
    <GuestShell>
      <BrandArea brand={v.brand}>
        <h1 className="text-2xl font-semibold">{t('queue.title')}</h1>
        <p className="mb-6 text-ink-soft">
          <bdi>{lang === 'ar' ? (v.nameAr ?? v.name) : v.name}</bdi>
        </p>
        {v.waitlist ? (
          <Join branchId={branchId} venue={v} />
        ) : (
          <div className="grid gap-3">
            <EmptyState title={t('queue.closed')} />
            <Link
              to={`/book/${branchId}`}
              className="inline-flex min-h-12 items-center justify-center underline"
            >
              {t('guest.title')}
            </Link>
          </div>
        )}
      </BrandArea>
    </GuestShell>
  )
}

function Join({ branchId, venue }: { branchId: string; venue: BookingVenue }) {
  const t = useT('reservations')
  const errorText = useErrorText('reservations')
  const { lang } = useI18n()
  const navigate = useNavigate()
  const known = useGuestDetails()
  const [party, setParty] = useState(2)
  const [form, setForm] = useState({ name: known?.name ?? '', phone: known?.phone ?? '' })
  const [allergies, setAllergies] = useState<Allergen[]>([])
  const [agreed, setAgreed] = useState(false)
  const [requestKey] = useState(newId)
  const join = useAction(reservationsApi.onlineWait, {
    onDone: ({ token }) => {
      rememberBooking(branchId, token, form)
      navigate(`/book/manage/${token}`)
    },
  })
  const ready =
    form.name.trim().length > 0 &&
    form.phone.replace(/\D/g, '').length >= 7 &&
    (allergies.length === 0 || agreed)
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (ready) {
      join.mutate({
        params: { branchId },
        body: {
          partySize: party,
          ...form,
          language: lang,
          allergies,
          ...(allergies.length ? { allergyConsent: true as const } : {}),
          requestKey,
        },
      })
    }
  }
  return (
    <form onSubmit={submit} className="grid gap-5">
      <GuestParty value={party} min={1} max={Math.max(venue.maxParty, 2)} onChange={setParty} />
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
      <AllergyChips legend={t('guest.allergies')} value={allergies} onChange={setAllergies} />
      {allergies.length > 0 && (
        <CheckboxField label={CONSENT_WORDING.allergy[lang]} checked={agreed} onChange={setAgreed} />
      )}
      {join.error && (
        <p role="alert" className="text-danger">
          {errorText(join.error)}
        </p>
      )}
      <Button type="submit" size="lg" busy={join.isPending} disabled={!ready}>
        {t('queue.join')}
      </Button>
    </form>
  )
}
