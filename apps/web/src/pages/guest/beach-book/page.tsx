import { beachPublicApi, type OnlineBeach } from '@mubinflow/contracts'
import { type FormEvent, useEffect, useState } from 'react'
import { useParams, useSearchParams } from 'react-router'
import { GuestShell } from '@/features/reservations/guest-shell'
import { CountField } from '@/features/segments/common.tsx'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { cx } from '@/shared/lib/cx'
import { sendingDone, sendingKey } from '@/shared/lib/sending-key.ts'
import { BrandArea, Button, EmptyState, Loading, TextField, useErrorText } from '@/shared/ui'

export default function BeachBookPage() {
  const { branchId = '' } = useParams()
  const booking = useSearchParams()[0].get('booking')
  return (
    <GuestShell>
      {booking ? <Status branchId={branchId} id={booking} /> : <Book branchId={branchId} />}
    </GuestShell>
  )
}

/** Back from the payment page. The money is confirmed by the payment company, which can take a moment. */
function Status({ branchId, id }: { branchId: string; id: string }) {
  const t = useT('segments')
  const format = useFormat()
  const { lang } = useI18n()
  const pickName = (en: string, ar: string | null) => (lang === 'ar' ? (ar ?? en) : en)
  const status = useApi(beachPublicApi.status, { params: { branchId, id }, every: 3_000 })
  if (status.error) return <EmptyState title={t('online.no_page')} />
  if (!status.data) return <Loading />
  const s = status.data
  return (
    <div className="grid gap-3 text-center" role="status">
      <h1 className="text-2xl font-semibold">{t(`online.state.${s.status}`)}</h1>
      <p className="text-lg">
        {s.name} ·{' '}
        {s.spot ?? (s.passName ? <bdi>{pickName(s.passName, s.passNameAr)}</bdi> : t('online.pass'))} ·{' '}
        {format.date(s.day)} · {t('people', { count: s.persons })}
      </p>
      {s.status !== 'cancelled' && <p className="text-ink-soft">{t(`online.hint.${s.status}`)}</p>}
    </div>
  )
}

function Book({ branchId }: { branchId: string }) {
  const t = useT('segments')
  const { lang } = useI18n()
  const [day, setDay] = useState('')
  const page = useApi(beachPublicApi.page, {
    params: { branchId },
    query: day ? { day } : {},
    keepPrevious: true,
  })
  if (page.error) {
    return (
      <>
        <h1 className="sr-only">{t('online.title')}</h1>
        <EmptyState title={t('online.no_page')} />
      </>
    )
  }
  if (!page.data) return <Loading />
  const v = page.data
  const pick = (en: string, ar: string | null) => (lang === 'ar' ? (ar ?? en) : en)
  return (
    <BrandArea brand={v.brand}>
      <h1 className="text-2xl font-semibold">
        <bdi>{pick(v.venueName, v.venueNameAr)}</bdi>
      </h1>
      <p className="mb-5 text-ink-soft">
        <bdi>{pick(v.branchName, v.branchNameAr)}</bdi> · {t('online.title')}
      </p>
      <Choose branchId={branchId} page={v} stale={page.isPlaceholderData} day={day || v.day} onDay={setDay} />
    </BrandArea>
  )
}

function Choose({
  branchId,
  page,
  stale,
  day,
  onDay,
}: {
  branchId: string
  page: OnlineBeach
  /** The places shown are still those of the day before. */
  stale: boolean
  day: string
  onDay: (day: string) => void
}) {
  const t = useT('segments')
  const name = useLocalName()
  const format = useFormat()
  const errorText = useErrorText('segments')
  const { lang } = useI18n()
  const [choice, setChoice] = useState<{ spotId: string | null; menuItemId: string | null } | null>(null)
  const [who, setWho] = useState('')
  const [phone, setPhone] = useState('')
  const [persons, setPersons] = useState<number | null>(2)
  const [problem, setProblem] = useState('')
  const book = useAction(beachPublicApi.book, { refreshes: [beachPublicApi.page] })
  const choose = (next: { spotId: string | null; menuItemId: string | null }) => {
    setChoice(next)
    setProblem('')
  }
  // A place chosen for one day is not carried to a day that does not offer it.
  useEffect(() => {
    if (stale || !choice) return
    const there =
      page.spots.some((s) => s.id === choice.spotId) ||
      page.passes.some((p) => p.menuItemId === choice.menuItemId)
    if (!there) setChoice(null)
  }, [page, stale, choice])
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!choice || stale) return
    const booking = {
      day: page.day,
      ...choice,
      name: who,
      phone,
      persons: persons ?? 1,
      language: lang,
    }
    // Sent again after the answer got lost, it is the same booking and not a second one.
    const sending = `beach:${branchId}`
    book.mutate(
      { params: { branchId }, body: { requestId: sendingKey(sending, booking), ...booking } },
      {
        onSuccess: (r) => {
          sendingDone(sending)
          window.location.assign(r.payUrl)
        },
        onError: (err) => setProblem(errorText(err)),
      },
    )
  }
  const option = (key: string, label: string, price: number, picked: boolean, onClick: () => void) => (
    <li key={key}>
      <button
        type="button"
        aria-pressed={picked}
        onClick={onClick}
        className={cx(
          'grid min-h-16 w-full rounded-card border-2 p-3 text-start',
          picked ? 'border-brand bg-brand-soft' : 'border-line bg-surface',
        )}
      >
        <span className="font-semibold">{label}</span>
        <span className="num text-ink-soft">{format.money(price)}</span>
      </button>
    </li>
  )
  return (
    <form onSubmit={submit} className="grid gap-4">
      <TextField
        label={t('day')}
        type="date"
        min={page.firstDate}
        max={page.lastDate}
        value={day}
        onChange={(e) => {
          setChoice(null)
          onDay(e.target.value)
        }}
      />
      {page.spots.length === 0 && page.passes.length === 0 && <p role="status">{t('online.full')}</p>}
      <ul className="grid grid-cols-2 gap-2" inert={stale} aria-busy={stale}>
        {page.spots.map((s) =>
          option(s.id, `${s.name} · ${t(`beach.kind.${s.kind}`)}`, s.priceFils, choice?.spotId === s.id, () =>
            choose({ spotId: s.id, menuItemId: null }),
          ),
        )}
        {page.passes.map((p) =>
          option(p.menuItemId, name(p), p.priceFils, choice?.menuItemId === p.menuItemId, () =>
            choose({ spotId: null, menuItemId: p.menuItemId }),
          ),
        )}
      </ul>
      {choice && (
        <>
          <TextField
            label={t('name')}
            required
            autoComplete="name"
            value={who}
            onChange={(e) => setWho(e.target.value)}
          />
          <TextField
            label={t('phone')}
            required
            type="tel"
            dir="ltr"
            autoComplete="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
          <CountField label={t('how_many')} value={persons} onChange={setPersons} />
          {problem && (
            <p role="alert" className="text-danger">
              {problem}
            </p>
          )}
          <Button
            type="submit"
            size="lg"
            busy={book.isPending}
            disabled={stale || !who.trim() || phone.trim().length < 6 || !persons}
          >
            {t('online.pay')}
          </Button>
        </>
      )}
    </form>
  )
}
