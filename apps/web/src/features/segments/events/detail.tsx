import {
  type CateringDetail,
  floorApi,
  QUOTE_LINE_KINDS,
  type QuoteLine,
  type QuoteLineKind,
} from '@mubinflow/contracts'
import { type Fils, newId } from '@mubinflow/core'
import { type FormEvent, useState } from 'react'
import { useParams } from 'react-router'
import { CountField, ItemPicker } from '@/features/segments/common.tsx'
import { EventForm } from '@/features/segments/event-form.tsx'
import { useEventKind } from '@/features/segments/events/kind.ts'
import { STATUS_TONES } from '@/features/segments/status.ts'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Card,
  CheckboxField,
  ConfirmDialog,
  Dialog,
  LinkButton,
  MoneyField,
  PageHeader,
  QueryView,
  SelectField,
  TextArea,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

const useRefresh = () => {
  const { api } = useEventKind()
  return [api.event, api.events]
}

export default function EventDetail() {
  const { api } = useEventKind()
  const { id = '' } = useParams()
  const event = useApi(api.event, { params: { id }, live: ['segments'] })
  return <QueryView query={event}>{(data) => <Event event={data} />}</QueryView>
}

function useToastError() {
  const toast = useToast()
  const errorText = useErrorText('segments')
  return (e: unknown) => toast('error', errorText(e))
}

function Event({ event }: { event: CateringDetail }) {
  const { api, atVenue } = useEventKind()
  const refresh = useRefresh()
  const t = useT('segments')
  const format = useFormat()
  const onError = useToastError()
  const [editing, setEditing] = useState(false)
  const [quoting, setQuoting] = useState(false)
  const [paying, setPaying] = useState(false)
  const [sending, setSending] = useState(false)
  const status = useAction(api.setStatus, { refreshes: refresh })
  const accept = useAction(api.accept, { refreshes: refresh })
  const [expired, setExpired] = useState<number | null>(null)
  const acceptVersion = (version: number, confirmExpired = false) =>
    accept.mutate(
      { params: { id: event.id }, body: { version, confirmExpired } },
      {
        onSuccess: () => setExpired(null),
        onError: (e) => (e.code === 'quote_expired' ? setExpired(version) : onError(e)),
      },
    )
  const open = event.status !== 'done' && event.status !== 'cancelled'
  const canQuote = event.status === 'inquiry' || event.status === 'quoted'
  const due = (event.totalFils ?? 0) - event.paidFils - event.writtenOffFils
  const accepted = event.quotes.find((q) => q.version === event.acceptedVersion)
  const localName = useLocalName()
  const plan = useApi(floorApi.getPlan, { enabled: event.areaId !== null })
  const area = plan.data?.areas.find((a) => a.id === event.areaId)
  return (
    <>
      <PageHeader
        title={event.title}
        intro={[
          event.clientName,
          format.date(event.day),
          event.startTime,
          t('people', { count: event.guests }),
          area ? localName(area) : event.place,
        ]
          .filter(Boolean)
          .join(' · ')}
        actions={
          <>
            <Badge tone={STATUS_TONES[event.status]}>{t(`catering.status.${event.status}`)}</Badge>
            {event.status !== 'cancelled' && (
              <Button variant="secondary" onClick={() => setEditing(true)}>
                {t('edit')}
              </Button>
            )}
          </>
        }
      />
      <div className="grid gap-5 lg:max-w-4xl">
        <Card
          title={t('catering.quotes')}
          actions={
            canQuote && (
              <Button size="sm" onClick={() => setQuoting(true)}>
                {t(event.quotes.length ? 'catering.new_version' : 'catering.make_quote')}
              </Button>
            )
          }
        >
          {event.quotes.length === 0 ? (
            <p className="text-ink-soft">{t('catering.no_quote')}</p>
          ) : (
            <ul className="grid gap-4">
              {event.quotes.map((q) => (
                <li key={q.id} className="flex flex-wrap items-center justify-between gap-3">
                  <span>
                    <span className="font-semibold">{t('catering.version', { version: q.version })}</span>
                    {' · '}
                    {t('people', { count: q.guests })}
                    {' · '}
                    <span className="num">{format.money(q.totalFils)}</span>
                    {event.acceptedVersion === q.version && (
                      <>
                        {' '}
                        <Badge tone="good">{t('catering.accepted')}</Badge>
                      </>
                    )}
                  </span>
                  <span className="flex gap-2">
                    <LinkButton
                      size="sm"
                      variant="secondary"
                      to={`/print/quote/${event.id}?version=${q.version}${atVenue ? '&at=venue' : ''}`}
                    >
                      {t('catering.print')}
                    </LinkButton>
                    {event.status === 'quoted' && (
                      <Button size="sm" busy={accept.isPending} onClick={() => acceptVersion(q.version)}>
                        {t('catering.accept')}
                      </Button>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {event.quotes.length > 0 && <Sent event={event} onSend={() => setSending(true)} />}
        </Card>

        {(accepted || event.invoices.length > 0) && (
          <Card
            title={t('catering.money')}
            actions={
              due > 0 &&
              accepted && (
                <Button size="sm" onClick={() => setPaying(true)}>
                  {t('catering.take_money')}
                </Button>
              )
            }
          >
            <p className="mb-3 text-lg font-semibold">
              {t('catering.balance', {
                paid: format.money(event.paidFils),
                due: format.money(Math.max(0, due)),
              })}
            </p>
            <ul className="grid gap-2">
              {event.invoices.map((i) => (
                <li key={i.id} className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    {t(`catering.part.${i.kind}`)} · <span dir="ltr">{i.invoiceNumber}</span> ·{' '}
                    {t(`catering.method.${i.method}`)} ·{' '}
                    <span className="num">{format.money(i.totalFils)}</span>
                    {i.creditedFils > 0 && (
                      <>
                        {' '}
                        <Badge tone="danger">
                          {t('catering.credited', { amount: format.money(i.creditedFils) })}
                        </Badge>
                      </>
                    )}
                  </span>
                  <LinkButton size="sm" variant="quiet" to={`/print/invoice/${i.invoiceId}`}>
                    {t('catering.invoice')}
                  </LinkButton>
                </li>
              ))}
            </ul>
          </Card>
        )}

        {event.quotes.length > 0 && <Plan event={event} />}
        {event.quotes.length > 0 && <Costs event={event} />}

        {open && (
          <div className="flex flex-wrap gap-2">
            {event.status === 'accepted' && (
              <Button
                variant="secondary"
                onClick={() =>
                  status.mutate({ params: { id: event.id }, body: { status: 'done' } }, { onError })
                }
              >
                {t('catering.done')}
              </Button>
            )}
            <Button
              variant="quiet"
              onClick={() =>
                status.mutate({ params: { id: event.id }, body: { status: 'cancelled' } }, { onError })
              }
            >
              {t('catering.cancel')}
            </Button>
          </div>
        )}
      </div>
      <ConfirmDialog
        open={expired !== null}
        onClose={() => setExpired(null)}
        onConfirm={() => expired !== null && acceptVersion(expired, true)}
        title={t('catering.expired_title')}
        body={t('catering.expired_body')}
        action={t('catering.expired_accept')}
        busy={accept.isPending}
      />
      {editing && (
        <EventForm start={event} onClose={() => setEditing(false)} onSaved={() => setEditing(false)} />
      )}
      {sending && <SendForm event={event} onClose={() => setSending(false)} />}
      {quoting && <QuoteForm event={event} onClose={() => setQuoting(false)} />}
      {paying && accepted && (
        <PayForm
          event={event}
          deposit={event.invoices.length === 0 ? accepted.depositFils : due}
          due={due}
          onClose={() => setPaying(false)}
        />
      )}
    </>
  )
}

/** What was sent to the client, and the way to send the newest version. */
function Sent({ event, onSend }: { event: CateringDetail; onSend: () => void }) {
  const t = useT('segments')
  const format = useFormat()
  const open = event.status === 'quoted' || event.status === 'accepted'
  const ready = event.canSend.email || event.canSend.whatsapp
  return (
    <div className="mt-4 grid gap-2 border-t border-line pt-3">
      {event.acceptedBy && <p role="status">{t('catering.accepted_by', { name: event.acceptedBy })}</p>}
      {event.sends.length > 0 && (
        <ul className="grid gap-1 text-sm">
          {event.sends.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-2">
              <span>
                {t('catering.version', { version: s.version })} · <bdi>{s.recipient}</bdi> ·{' '}
                {format.dateTime(s.at)}
              </span>
              <Badge tone={s.status === 'failed' ? 'danger' : s.status === 'sent' ? 'good' : 'neutral'}>
                {t(`catering.send_status.${s.status}`)}
              </Badge>
            </li>
          ))}
        </ul>
      )}
      {open &&
        (ready ? (
          <Button variant="secondary" className="justify-self-start" onClick={onSend}>
            {t('catering.send')}
          </Button>
        ) : (
          <p className="text-sm text-ink-soft">{t('catering.send_setup')}</p>
        ))}
    </div>
  )
}

function SendForm({ event, onClose }: { event: CateringDetail; onClose: () => void }) {
  const { api } = useEventKind()
  const refresh = useRefresh()
  const t = useT('segments')
  const { lang } = useI18n()
  const onError = useToastError()
  const ways = (['email', 'whatsapp'] as const).filter((w) => event.canSend[w])
  const [channel, setChannel] = useState<'email' | 'whatsapp'>(
    event.email && event.canSend.email ? 'email' : (ways[0] ?? 'email'),
  )
  const [language, setLanguage] = useState<'en' | 'ar'>(lang)
  const send = useAction(api.send, { refreshes: refresh, onDone: onClose })
  const to = channel === 'email' ? event.email : event.phone
  const submit = (e: FormEvent) => {
    e.preventDefault()
    send.mutate({ params: { id: event.id }, body: { channel, language } }, { onError })
  }
  return (
    <Dialog open onClose={onClose} title={t('catering.send')} description={t('catering.send_hint')}>
      <form onSubmit={submit} className="grid gap-3">
        <SelectField
          label={t('catering.send_by')}
          value={channel}
          onChange={(e) => setChannel(e.target.value as 'email')}
          options={ways.map((w) => ({ value: w, label: t(`catering.way.${w}`) }))}
        />
        <SelectField
          label={t('catering.send_language')}
          value={language}
          onChange={(e) => setLanguage(e.target.value as 'en')}
          options={[
            { value: 'en', label: 'English' },
            { value: 'ar', label: 'العربية' },
          ]}
        />
        <p>
          {to ? <bdi dir="ltr">{to}</bdi> : t(`errors.client_no_${channel === 'email' ? 'email' : 'phone'}`)}
        </p>
        <Button type="submit" busy={send.isPending} disabled={!to}>
          {t('catering.send_now')}
        </Button>
      </form>
    </Dialog>
  )
}

type Draft = {
  id: string
  kind: QuoteLineKind
  name: string
  nameAr: string
  menuItemId: string
  unitFils: Fils | null
  qty: number | null
}
const blank = (kind: QuoteLineKind): Draft => ({
  id: newId(),
  kind,
  name: '',
  nameAr: '',
  menuItemId: '',
  unitFils: null,
  qty: 1,
})
const toDraft = (l: QuoteLine): Draft => ({
  id: newId(),
  kind: l.kind,
  name: l.name,
  nameAr: l.nameAr ?? '',
  menuItemId: l.menuItemId ?? '',
  unitFils: l.unitFils,
  qty: l.qty,
})

/** A new version starts from the last one, so changing a price is two taps. */
function QuoteForm({ event, onClose }: { event: CateringDetail; onClose: () => void }) {
  const { api } = useEventKind()
  const refresh = useRefresh()
  const t = useT('segments')
  const format = useFormat()
  const onError = useToastError()
  const last = event.quotes[0]
  const [id] = useState(newId)
  const [guests, setGuests] = useState<number | null>(event.guests)
  const [lines, setLines] = useState<Draft[]>(() => (last ? last.lines.map(toDraft) : [blank('per_head')]))
  const [deposit, setDeposit] = useState<number | null>(last ? last.depositBp / 100 : 50)
  const [note, setNote] = useState(last?.note ?? '')
  const [validUntil, setValidUntil] = useState(last?.validUntil ?? '')
  const add = useAction(api.addQuote, { refreshes: refresh, onDone: onClose })
  const change = (lineId: string, patch: Partial<Draft>) =>
    setLines((all) => all.map((l) => (l.id === lineId ? { ...l, ...patch } : l)))
  const total = lines.reduce(
    (s, l) => s + (l.unitFils ?? 0) * (l.kind === 'per_head' ? (guests ?? 0) : (l.qty ?? 0)),
    0,
  )
  const ready = guests && total > 0 && lines.every((l) => l.name.trim() && l.unitFils !== null)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    add.mutate(
      {
        params: { id: event.id },
        body: {
          id,
          guests: guests ?? 0,
          depositBp: Math.min(100, deposit ?? 0) * 100,
          note,
          validUntil: validUntil || null,
          lines: lines.map((l) => ({
            id: l.id,
            kind: l.kind,
            name: l.name,
            nameAr: l.nameAr,
            menuItemId: l.menuItemId || null,
            unitFils: l.unitFils ?? 0,
            qty: l.qty ?? 1,
          })),
        },
      },
      { onError },
    )
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('catering.make_quote')}
      description={t('catering.vat_included')}
      kind="panel"
    >
      <form onSubmit={submit} className="grid gap-4">
        <CountField label={t('how_many')} value={guests} onChange={setGuests} />
        {lines.map((l, i) => (
          <fieldset key={l.id} className="grid gap-2 rounded-card border border-line p-3">
            <legend className="px-1 text-sm font-semibold">{t('catering.line', { n: i + 1 })}</legend>
            <SelectField
              label={t('catering.kind')}
              value={l.kind}
              onChange={(e) => change(l.id, { kind: e.target.value as QuoteLineKind })}
              options={QUOTE_LINE_KINDS.map((k) => ({ value: k, label: t(`catering.kind.${k}`) }))}
            />
            {l.kind === 'per_head' && (
              <ItemPicker
                label={t('catering.dish')}
                optional
                value={l.menuItemId}
                onChange={(menuItemId) => change(l.id, { menuItemId })}
              />
            )}
            <TextField
              label={t('catering.description')}
              value={l.name}
              onChange={(e) => change(l.id, { name: e.target.value })}
            />
            <TextField
              label={t('name_ar')}
              dir="rtl"
              value={l.nameAr}
              onChange={(e) => change(l.id, { nameAr: e.target.value })}
            />
            <div className="grid gap-2 sm:grid-cols-2">
              <MoneyField
                label={t(`catering.price.${l.kind}`)}
                value={l.unitFils}
                onChange={(unitFils) => change(l.id, { unitFils })}
              />
              {l.kind === 'hire' && (
                <CountField
                  label={t('catering.qty')}
                  value={l.qty}
                  onChange={(qty) => change(l.id, { qty })}
                />
              )}
            </div>
            {lines.length > 1 && (
              <Button
                variant="quiet"
                size="sm"
                onClick={() => setLines((all) => all.filter((x) => x.id !== l.id))}
              >
                {t('catering.remove_line')}
              </Button>
            )}
          </fieldset>
        ))}
        <Button variant="secondary" onClick={() => setLines((all) => [...all, blank('fixed')])}>
          {t('catering.add_line')}
        </Button>
        <CountField label={t('catering.deposit_percent')} value={deposit} onChange={setDeposit} />
        <TextField
          label={t('catering.valid_until')}
          type="date"
          value={validUntil}
          onChange={(e) => setValidUntil(e.target.value)}
        />
        <TextArea label={t('catering.terms')} value={note} onChange={(e) => setNote(e.target.value)} />
        <p className="text-xl font-semibold" role="status">
          {t('catering.total_is', { amount: format.money(total) })}
        </p>
        <Button type="submit" size="lg" busy={add.isPending} disabled={!ready}>
          {t('catering.save_quote')}
        </Button>
      </form>
    </Dialog>
  )
}

function PayForm({
  event,
  deposit,
  due,
  onClose,
}: {
  event: CateringDetail
  deposit: Fils
  due: Fils
  onClose: () => void
}) {
  const { api } = useEventKind()
  const refresh = useRefresh()
  const t = useT('segments')
  const format = useFormat()
  const onError = useToastError()
  const [paymentId] = useState(newId)
  const [amount, setAmount] = useState<Fils | null>(Math.min(deposit, due))
  const [method, setMethod] = useState<'bank_transfer' | 'card' | 'cash'>('bank_transfer')
  const take = useAction(api.takePayment, { refreshes: refresh, onDone: onClose })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    take.mutate(
      { params: { id: event.id }, body: { paymentId, method, amountFils: amount ?? 0 } },
      { onError },
    )
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('catering.take_money')}
      description={t('catering.take_money_hint')}
    >
      <form onSubmit={submit} className="grid gap-3">
        <MoneyField
          label={t('amount')}
          hint={t('catering.left_is', { amount: format.money(due) })}
          value={amount}
          onChange={setAmount}
        />
        <SelectField
          label={t('catering.how_paid')}
          value={method}
          onChange={(e) => setMethod(e.target.value as 'cash')}
          options={(['bank_transfer', 'card', 'cash'] as const).map((m) => ({
            value: m,
            label: t(`catering.method.${m}`),
          }))}
        />
        <Button type="submit" busy={take.isPending} disabled={!amount || amount > due}>
          {t('catering.issue', { amount: format.money(amount ?? 0) })}
        </Button>
      </form>
    </Dialog>
  )
}

function Plan({ event }: { event: CateringDetail }) {
  const { api } = useEventKind()
  const refresh = useRefresh()
  const t = useT('segments')
  const format = useFormat()
  const onError = useToastError()
  const localName = useLocalName()
  const [name, setName] = useState('')
  const [qty, setQty] = useState<number | null>(1)
  const [kind, setKind] = useState<'pick' | 'hire'>('pick')
  const fill = useAction(api.planFromQuote, { refreshes: refresh })
  const save = useAction(api.saveItem, { refreshes: refresh })
  const remove = useAction(api.removeItem, { refreshes: refresh })
  const add = (e: FormEvent) => {
    e.preventDefault()
    save.mutate(
      { params: { eventId: event.id, id: newId() }, body: { kind, name, qty: qty ?? 1 } },
      { onSuccess: () => setName(''), onError },
    )
  }
  return (
    <Card
      title={t('catering.plan')}
      actions={
        <Button
          size="sm"
          variant="secondary"
          busy={fill.isPending}
          onClick={() => fill.mutate({ params: { id: event.id } }, { onError })}
        >
          {t('catering.fill_plan')}
        </Button>
      }
    >
      {(['pick', 'hire'] as const).map((k) => {
        const items = event.plan.filter((p) => p.kind === k)
        if (items.length === 0) return null
        return (
          <section key={k} className="mb-4">
            <h3 className="mb-1 font-semibold">{t(`catering.list.${k}`)}</h3>
            <ul>
              {items.map((p) => (
                <li
                  key={p.id}
                  className="flex items-center justify-between gap-3 border-b border-line last:border-0"
                >
                  <CheckboxField
                    label={`${format.number(p.qty)} × ${localName(p)}`}
                    checked={p.done}
                    onChange={(done) =>
                      save.mutate(
                        {
                          params: { eventId: event.id, id: p.id },
                          body: { kind: p.kind, name: p.name, qty: p.qty, supplier: p.supplier, done },
                        },
                        { onError },
                      )
                    }
                  />
                  <Button
                    size="sm"
                    variant="quiet"
                    data-no-print
                    onClick={() => remove.mutate({ params: { eventId: event.id, id: p.id } }, { onError })}
                  >
                    {t('catering.remove_line')}
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        )
      })}
      {event.plan.length === 0 && <p className="mb-3 text-ink-soft">{t('catering.plan_empty')}</p>}
      <form onSubmit={add} className="flex flex-wrap items-end gap-2" data-no-print>
        <div className="w-36">
          <SelectField
            label={t('catering.list_name')}
            value={kind}
            onChange={(e) => setKind(e.target.value as 'pick')}
            options={(['pick', 'hire'] as const).map((k) => ({ value: k, label: t(`catering.list.${k}`) }))}
          />
        </div>
        <TextField
          label={t('catering.item')}
          className="min-w-40 flex-1"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <div className="w-24">
          <CountField label={t('catering.qty')} value={qty} onChange={setQty} />
        </div>
        <Button type="submit" variant="secondary" disabled={!name.trim() || !qty}>
          {t('catering.add_item')}
        </Button>
      </form>
    </Card>
  )
}

/** What the event takes from the store room, what it costs and what is left. */
function Costs({ event }: { event: CateringDetail }) {
  const { api } = useEventKind()
  const t = useT('segments')
  const name = useLocalName()
  const format = useFormat()
  const onError = useToastError()
  const costs = useApi(api.costs, { params: { id: event.id }, live: ['segments', 'stock'] })
  const take = useAction(api.takeGoods, { refreshes: [api.costs] })
  const other = useAction(api.setOtherCost, { refreshes: [api.costs] })
  const [typed, setTyped] = useState<Fils | null>(null)
  const amount = (qty: number, unit: string) =>
    unit === 'g' && qty >= 1_000_000
      ? t('kg', { count: format.number(qty / 1_000_000) })
      : unit === 'g'
        ? t('grams', { count: format.number(qty / 1_000) })
        : unit === 'ml'
          ? t('catering.litres', { count: format.number(qty / 1_000_000) })
          : format.number(qty / 1_000)
  return (
    <Card title={t('catering.goods')}>
      <QueryView query={costs}>
        {(c) => (
          <div className="grid gap-3">
            {c.ingredients.length === 0 ? (
              <p className="text-ink-soft">{t('catering.no_ingredients')}</p>
            ) : (
              <ul>
                {c.ingredients.map((i) => (
                  <li
                    key={i.ingredientId}
                    className="flex justify-between gap-3 border-b border-line py-1 last:border-0"
                  >
                    <bdi>{name(i)}</bdi>
                    <bdi className="num">{amount(i.qty, i.baseUnit)}</bdi>
                  </li>
                ))}
              </ul>
            )}
            {c.dishesWithoutRecipe > 0 && (
              <p className="text-warn">{t('catering.without_recipe', { count: c.dishesWithoutRecipe })}</p>
            )}
            <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
              <dt>{t('catering.net_sales')}</dt>
              <dd className="text-end num">{format.money(c.netSalesFils)}</dd>
              <dt>{t(c.goodsTakenAt ? 'catering.ingredient_cost' : 'catering.expected_cost')}</dt>
              <dd className="text-end num">{format.money(c.ingredientCostFils)}</dd>
              <dt>{t('catering.other_cost')}</dt>
              <dd className="text-end num">{format.money(c.otherCostFils)}</dd>
              <dt className="font-semibold">{t('catering.profit')}</dt>
              <dd className="text-end font-semibold num">{format.money(c.profitFils)}</dd>
            </dl>
            {c.costIncomplete && <p className="text-sm text-ink-soft">{t('catering.cost_incomplete')}</p>}
            <div className="flex flex-wrap items-end gap-2" data-no-print>
              <MoneyField label={t('catering.other_cost')} value={typed} onChange={setTyped} />
              <Button
                variant="secondary"
                disabled={typed === null}
                onClick={() =>
                  other.mutate({ params: { id: event.id }, body: { otherCostFils: typed ?? 0 } }, { onError })
                }
              >
                {t('common:save')}
              </Button>
              {c.goodsTakenAt ? (
                <Badge tone="good">{t('catering.goods_taken', { date: format.date(c.goodsTakenAt) })}</Badge>
              ) : (
                (event.status === 'accepted' || event.status === 'done') && (
                  <Button
                    busy={take.isPending}
                    onClick={() => take.mutate({ params: { id: event.id } }, { onError })}
                  >
                    {t('catering.take_goods')}
                  </Button>
                )
              )}
            </div>
          </div>
        )}
      </QueryView>
    </Card>
  )
}
