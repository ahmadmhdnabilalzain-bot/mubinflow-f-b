import { type TicketPage, ticketsPublicApi } from '@mubinflow/contracts'
import { type FormEvent, useState } from 'react'
import { useParams, useSearchParams } from 'react-router'
import { renderSVG } from 'uqr'
import { GuestShell } from '@/features/reservations/guest-shell'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { cx } from '@/shared/lib/cx'
import { sendingDone, sendingKey } from '@/shared/lib/sending-key.ts'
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

export default function TicketsPage() {
  const { branchId = '' } = useParams()
  const order = useSearchParams()[0].get('order')
  return (
    <GuestShell>{order ? <Status branchId={branchId} id={order} /> : <Buy branchId={branchId} />}</GuestShell>
  )
}

/** Back from the payment page, and what is shown at the door. The payment can take a moment to be confirmed. */
function Status({ branchId, id }: { branchId: string; id: string }) {
  const t = useT('nightlife')
  const format = useFormat()
  const name = useLocalName()
  const status = useApi(ticketsPublicApi.status, { params: { branchId, id }, every: 3_000 })
  if (status.error) return <EmptyState title={t('tickets.no_page')} />
  if (!status.data) return <Loading />
  const s = status.data
  return (
    <div className="grid justify-items-center gap-3 text-center" role="status">
      <h1 className="text-2xl font-semibold">{t(`tickets.state.${s.status}`)}</h1>
      <p className="text-lg">
        <bdi>{name({ name: s.eventName, nameAr: s.eventNameAr })}</bdi> · {format.date(s.date)} ·{' '}
        <span dir="ltr">{s.doorsAt}</span>
      </p>
      <p>
        <bdi>{s.name}</bdi> · <bdi>{name({ name: s.tierName, nameAr: s.tierNameAr })}</bdi> ·{' '}
        {t('tickets.people', { count: s.people })}
      </p>
      {s.code && (
        <>
          <img
            className="size-56 rounded-card border border-line bg-white p-2"
            alt={t('tickets.code')}
            src={`data:image/svg+xml;utf8,${encodeURIComponent(renderSVG(s.code))}`}
          />
          <p className="font-mono text-xl" dir="ltr">
            {s.code}
          </p>
        </>
      )}
      {s.status !== 'cancelled' && <p className="text-ink-soft">{t(`tickets.hint.${s.status}`)}</p>}
    </div>
  )
}

function Buy({ branchId }: { branchId: string }) {
  const t = useT('nightlife')
  const name = useLocalName()
  const page = useApi(ticketsPublicApi.page, { params: { branchId } })
  if (page.error) {
    return (
      <>
        <h1 className="sr-only">{t('tickets.title')}</h1>
        <EmptyState title={t('tickets.no_page')} />
      </>
    )
  }
  if (!page.data) return <Loading />
  const v = page.data
  return (
    <BrandArea brand={v.brand}>
      <h1 className="text-2xl font-semibold">
        <bdi>{name({ name: v.venueName, nameAr: v.venueNameAr })}</bdi>
      </h1>
      <p className="mb-5 text-ink-soft">
        <bdi>{name({ name: v.branchName, nameAr: v.branchNameAr })}</bdi> · {t('tickets.title')}
      </p>
      {v.events.length === 0 ? (
        <EmptyState title={t('tickets.none')} />
      ) : (
        <Choose branchId={branchId} events={v.events} />
      )}
    </BrandArea>
  )
}

function Choose({ branchId, events }: { branchId: string; events: TicketPage['events'] }) {
  const t = useT('nightlife')
  const name = useLocalName()
  const format = useFormat()
  const errorText = useErrorText('nightlife')
  const { lang } = useI18n()
  const [choice, setChoice] = useState<{ eventId: string; tierId: string } | null>(null)
  const [people, setPeople] = useState(1)
  const [who, setWho] = useState('')
  const [phone, setPhone] = useState('')
  const [ofAge, setOfAge] = useState(false)
  const [problem, setProblem] = useState('')
  const buy = useAction(ticketsPublicApi.buy, { refreshes: [ticketsPublicApi.page] })
  const event = events.find((e) => e.id === choice?.eventId)
  const tier = event?.tiers.find((x) => x.id === choice?.tierId)
  const count = Math.min(people, Math.max(1, tier?.left ?? 1))
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!choice || !tier || !ofAge) return
    const order = { ...choice, people: count, name: who, phone, ofAge: true as const, language: lang }
    // Sent again after the answer got lost, it is the same order and not a second one.
    const sending = `tickets:${branchId}`
    buy.mutate(
      { params: { branchId }, body: { requestId: sendingKey(sending, order), ...order } },
      {
        onSuccess: (r) => {
          sendingDone(sending)
          window.location.assign(r.payUrl)
        },
        onError: (err) => setProblem(errorText(err)),
      },
    )
  }
  return (
    <form onSubmit={submit} className="grid gap-5">
      {events.map((night) => (
        <section key={night.id} className="grid gap-2">
          <h2 className="text-lg font-semibold">
            <bdi>{name(night)}</bdi>
          </h2>
          <p className="text-ink-soft">
            {format.date(night.date)} · <span dir="ltr">{night.doorsAt}</span>
            {night.minAge ? ` · ${t('tickets.age', { age: night.minAge })}` : ''}
            {night.permitNumber ? ` · ${t('tickets.permit', { number: night.permitNumber })}` : ''}
          </p>
          <ul className="grid gap-2">
            {night.tiers.map((kind) => (
              <li key={kind.id}>
                <button
                  type="button"
                  aria-pressed={choice?.tierId === kind.id}
                  disabled={kind.left === 0}
                  onClick={() => {
                    setChoice({ eventId: night.id, tierId: kind.id })
                    setProblem('')
                  }}
                  className={cx(
                    'flex min-h-16 w-full items-center justify-between gap-3 rounded-card border-2 p-3 text-start',
                    choice?.tierId === kind.id ? 'border-brand bg-brand-soft' : 'border-line bg-surface',
                    'disabled:opacity-60',
                  )}
                >
                  <span className="font-semibold">
                    <bdi>{name(kind)}</bdi>
                  </span>
                  <span className="num">
                    {kind.left === 0 ? t('tickets.sold_out') : format.money(kind.priceFils)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {event && tier && (
        <>
          <SelectField
            label={t('tickets.how_many')}
            value={String(count)}
            onChange={(e) => setPeople(Number(e.target.value))}
            options={Array.from({ length: tier.left }, (_, i) => ({
              value: String(i + 1),
              label: String(i + 1),
            }))}
          />
          <TextField
            label={t('entry.name')}
            required
            autoComplete="name"
            value={who}
            onChange={(e) => setWho(e.target.value)}
          />
          <TextField
            label={t('entry.phone')}
            required
            type="tel"
            dir="ltr"
            autoComplete="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
          <CheckboxField
            label={t('tickets.of_age', { age: event.minAge ?? 21 })}
            checked={ofAge}
            onChange={setOfAge}
          />
          {problem && (
            <p role="alert" className="text-danger">
              {problem}
            </p>
          )}
          <Button
            type="submit"
            size="lg"
            busy={buy.isPending}
            disabled={!who.trim() || phone.trim().length < 6 || !ofAge || tier.left === 0}
          >
            {t('tickets.pay', { amount: format.money(tier.priceFils * count) })}
          </Button>
        </>
      )}
    </form>
  )
}
