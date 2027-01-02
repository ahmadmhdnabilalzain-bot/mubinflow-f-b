import { type Allergen, CONSENT_WORDING, type GuestAccount, guestAccountApi } from '@mubinflow/contracts'
import { type FormEvent, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { accountSession, keepAccountSession, useGuestDetails } from '@/entities/guest-visit'
import { AllergyChips } from '@/features/reservations/allergy-chips'
import { GuestShell } from '@/features/reservations/guest-shell'
import { useAction } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, Card, CheckboxField, Loading, TextField, useErrorText } from '@/shared/ui'

export default function MyAccountPage() {
  const t = useT('guestaccount')
  const { slug = '' } = useParams()
  const [session, setSession] = useState(() => accountSession(slug))
  const keep = (next: string | null) => {
    keepAccountSession(slug, next)
    setSession(next)
  }
  return (
    <GuestShell>
      <Link to={`/v/${slug}`} className="inline-flex min-h-12 items-center font-medium underline">
        {t('back')}
      </Link>
      <h1 className="mb-4 text-2xl font-semibold">{t('title')}</h1>
      {session ? (
        <Account slug={slug} session={session} onSignedOut={() => keep(null)} />
      ) : (
        <SignIn slug={slug} onSignedIn={keep} />
      )}
    </GuestShell>
  )
}

function SignIn({ slug, onSignedIn }: { slug: string; onSignedIn: (session: string) => void }) {
  const t = useT('guestaccount')
  const { lang } = useI18n()
  const errorText = useErrorText('guestaccount')
  const known = useGuestDetails()
  const [name, setName] = useState(known?.name ?? '')
  const [phone, setPhone] = useState(known?.phone ?? '')
  const [code, setCode] = useState('')
  const [wrong, setWrong] = useState(false)
  const send = useAction(guestAccountApi.sendCode, {})
  const enter = useAction(guestAccountApi.signIn, {
    onDone: ({ session }) => (session ? onSignedIn(session) : setWrong(true)),
  })
  const attempt = send.data?.attempt
  const submit = (e: FormEvent) => {
    e.preventDefault()
    setWrong(false)
    if (attempt) enter.mutate({ params: { slug }, body: { attempt, code, name } })
    else send.mutate({ params: { slug }, body: { phone, language: lang } })
  }
  const failed = enter.error ?? send.error
  return (
    <form className="grid gap-4" onSubmit={submit}>
      <p className="text-ink-soft">{t('why')}</p>
      <TextField
        label={t('name')}
        autoComplete="name"
        required
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <TextField
        label={t('mobile')}
        type="tel"
        dir="ltr"
        autoComplete="tel"
        required
        disabled={Boolean(attempt)}
        value={phone}
        onChange={(e) => setPhone(e.target.value)}
      />
      {attempt && (
        <TextField
          label={t('code')}
          hint={t('code_sent')}
          inputMode="numeric"
          autoComplete="one-time-code"
          dir="ltr"
          required
          value={code}
          onChange={(e) => setCode(e.target.value.trim())}
        />
      )}
      {wrong && (
        <p role="alert" className="text-danger">
          {t('wrong_code')}
        </p>
      )}
      {failed && (
        <p role="alert" className="text-danger">
          {errorText(failed)}
        </p>
      )}
      <Button type="submit" size="lg" busy={send.isPending || enter.isPending}>
        {attempt ? t('sign_in') : t('send_code')}
      </Button>
      {attempt && (
        <Button
          variant="quiet"
          onClick={() => {
            setCode('')
            send.reset()
          }}
        >
          {t('start_again')}
        </Button>
      )}
    </form>
  )
}

function Account({ slug, session, onSignedOut }: { slug: string; session: string; onSignedOut: () => void }) {
  const t = useT('guestaccount')
  const errorText = useErrorText('guestaccount')
  // Sent in the body, so that the sign-in is never part of an address or a server's log of addresses.
  const read = useAction(guestAccountApi.read, {})
  const { mutate } = read
  useEffect(() => mutate({ params: { slug }, body: { session } }), [mutate, slug, session])
  const signOut = useAction(guestAccountApi.signOut, { onDone: onSignedOut })
  const over = (read.error as { code?: string } | null)?.code === 'guest_signed_out'
  useEffect(() => {
    if (over) onSignedOut()
  }, [over, onSignedOut])
  if (read.error) return <p role="alert">{errorText(read.error)}</p>
  if (!read.data) return <Loading />
  return (
    <div className="grid gap-4">
      <Details slug={slug} session={session} account={read.data} />
      <Allergies slug={slug} session={session} saved={read.data.allergies} />
      <Bookings bookings={read.data.bookings} />
      <Points loyalty={read.data.loyalty} />
      <Receipts receipts={read.data.receipts} />
      <YourData slug={slug} session={session} onErased={onSignedOut} />
      {([false, true] as const).map((everywhere) => (
        <Button
          key={String(everywhere)}
          variant={everywhere ? 'quiet' : 'secondary'}
          busy={signOut.isPending}
          onClick={() => signOut.mutate({ params: { slug }, body: { session, everywhere } })}
        >
          {t(everywhere ? 'sign_out_everywhere' : 'sign_out')}
        </Button>
      ))}
    </div>
  )
}

function YourData({ slug, session, onErased }: { slug: string; session: string; onErased: () => void }) {
  const t = useT('guestaccount')
  const errorText = useErrorText('guestaccount')
  const [sure, setSure] = useState(false)
  const download = useAction(guestAccountApi.download, {
    onDone: (data) => {
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
      const link = document.createElement('a')
      link.href = url
      link.download = 'my-data.json'
      link.click()
      URL.revokeObjectURL(url)
    },
  })
  const erase = useAction(guestAccountApi.erase, { onDone: onErased })
  const failed = download.error ?? erase.error
  const call = { params: { slug }, body: { session } }
  return (
    <Card title={t('data')}>
      <div className="grid gap-3">
        <Button variant="secondary" busy={download.isPending} onClick={() => download.mutate(call)}>
          {t('download')}
        </Button>
        {sure ? (
          <>
            <p>{t('erase_what')}</p>
            <Button variant="danger" busy={erase.isPending} onClick={() => erase.mutate(call)}>
              {t('erase_yes')}
            </Button>
            <Button variant="quiet" onClick={() => setSure(false)}>
              {t('erase_no')}
            </Button>
          </>
        ) : (
          <Button variant="quiet" onClick={() => setSure(true)}>
            {t('erase')}
          </Button>
        )}
        {failed && (
          <p role="alert" className="text-danger">
            {errorText(failed)}
          </p>
        )}
      </div>
    </Card>
  )
}

function Details({ slug, session, account }: { slug: string; session: string; account: GuestAccount }) {
  const t = useT('guestaccount')
  const { lang } = useI18n()
  const errorText = useErrorText('guestaccount')
  const [name, setName] = useState(account.name)
  const save = useAction(guestAccountApi.save, {})
  return (
    <Card title={t('details')}>
      <form
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          save.mutate({ params: { slug }, body: { session, name, language: lang } })
        }}
      >
        <TextField label={t('table_name')} required value={name} onChange={(e) => setName(e.target.value)} />
        <p>
          {t('mobile')}: <span dir="ltr">{account.phone}</span>
        </p>
        <p className="text-ink-soft">{t('number_change')}</p>
        {save.error && <p role="alert">{errorText(save.error)}</p>}
        {save.isSuccess && <p role="status">{t('saved')}</p>}
        <Button type="submit" busy={save.isPending} className="justify-self-start">
          {t('save')}
        </Button>
      </form>
    </Card>
  )
}

function Allergies({ slug, session, saved }: { slug: string; session: string; saved: Allergen[] }) {
  const t = useT('guestaccount')
  const { lang } = useI18n()
  const errorText = useErrorText('guestaccount')
  const [allergies, setAllergies] = useState(saved)
  const [consent, setConsent] = useState(saved.length > 0)
  const save = useAction(guestAccountApi.allergies, {})
  return (
    <Card title={t('allergies')}>
      <form
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          save.mutate({ params: { slug }, body: { session, allergies, consent } })
        }}
      >
        <AllergyChips legend={t('allergies_ask')} value={allergies} onChange={setAllergies} />
        {allergies.length > 0 && (
          <CheckboxField label={CONSENT_WORDING.allergy[lang]} checked={consent} onChange={setConsent} />
        )}
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
        {save.isSuccess && <p role="status">{t('saved')}</p>}
        <Button type="submit" busy={save.isPending} className="justify-self-start">
          {t('save_allergies')}
        </Button>
      </form>
    </Card>
  )
}

function Bookings({ bookings }: { bookings: GuestAccount['bookings'] }) {
  const t = useT('guestaccount')
  const tr = useT('reservations')
  const { lang } = useI18n()
  const format = useFormat()
  return (
    <Card title={t('bookings')}>
      {bookings.length === 0 && <p className="text-ink-soft">{t('no_bookings')}</p>}
      <ul className="grid gap-2">
        {bookings.map((b) => (
          <li key={b.manageToken}>
            <a
              href={`/book/manage/${b.manageToken}`}
              className="flex min-h-12 flex-wrap justify-between gap-2 underline"
            >
              <span>
                {t('booking', { date: format.date(b.at), time: format.time(b.at), people: b.partySize })}
                {' · '}
                <bdi>{(lang === 'ar' ? b.branchNameAr : null) ?? b.branchName}</bdi>
              </span>
              <span className="text-ink-soft">{tr(`status.${b.status}`)}</span>
            </a>
          </li>
        ))}
      </ul>
    </Card>
  )
}

function Points({ loyalty }: { loyalty: GuestAccount['loyalty'] }) {
  const t = useT('guestaccount')
  const { lang } = useI18n()
  const format = useFormat()
  if (!loyalty.pointsOn && loyalty.stamps.length === 0 && loyalty.cashbackFils === 0) return null
  return (
    <Card title={t('rewards')}>
      {loyalty.pointsOn && <p>{t('points', { points: loyalty.points })}</p>}
      {loyalty.cashbackFils > 0 && <p>{t('cashback', { amount: format.money(loyalty.cashbackFils) })}</p>}
      {loyalty.stamps.map((s) => (
        <p key={s.rewardId}>
          <bdi>{(lang === 'ar' ? s.nameAr : null) ?? s.name}</bdi>: {s.have} / {s.need}
        </p>
      ))}
    </Card>
  )
}

function Receipts({ receipts }: { receipts: GuestAccount['receipts'] }) {
  const t = useT('guestaccount')
  const format = useFormat()
  return (
    <Card title={t('receipts')}>
      {receipts.length === 0 && <p className="text-ink-soft">{t('no_receipts')}</p>}
      <ul className="grid gap-2">
        {receipts.map((r) => (
          <li key={r.token}>
            <a href={`/receipt/${r.token}`} className="flex min-h-12 justify-between gap-2 underline">
              <span>{format.date(r.issuedAt)}</span>
              <span>{format.money(r.totalFils)}</span>
            </a>
          </li>
        ))}
      </ul>
    </Card>
  )
}
