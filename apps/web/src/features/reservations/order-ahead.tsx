import { type GuestMenu, type OrderAhead, reservationsApi } from '@mubinflow/contracts'
import { Minus, Plus } from 'lucide-react'
import { useState } from 'react'
import { keptPicks } from '@/features/reservations/extras'
import { ApiError, useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  Card,
  CheckboxField,
  IconButton,
  SelectField,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

type Item = GuestMenu['items'][number]
interface Line {
  qty: number
  /** Picked option ids by group. */
  picks: Record<string, string[]>
  /** Picked dish by step of a set menu. */
  steps?: Record<string, string>
  /** Something to leave off or add, in the guest's words. */
  note?: string
}

const STEP = 15 * 60_000
const MAGHRIB = 'maghrib'
/** The moments that can be asked for, each quarter of an hour. */
const moments = (from: string, to: string) => {
  const list = [from]
  for (let at = Math.ceil(Date.parse(from) / STEP) * STEP; at <= Date.parse(to); at += STEP) {
    if (at > Date.parse(from)) list.push(new Date(at).toISOString())
  }
  return list
}

/** Food and drinks ordered with the booking, paid before coming. */
export function OrderAheadCard({ token }: { token: string }) {
  const t = useT('reservations')
  const view = useApi(reservationsApi.myOrderAhead, { params: { token } })
  // What was chosen while booking is waiting to be paid.
  const [open, setOpen] = useState(() => Object.values(keptPicks(token)).some((qty) => qty > 0))
  if (!view.data) return null
  const { order } = view.data
  return (
    <Card title={t('ahead.title')}>
      {order?.state === 'paid' ? (
        <Paid token={token} view={view.data} />
      ) : open ? (
        <Menu token={token} view={view.data} />
      ) : (
        <div className="grid gap-2">
          <p className="text-ink-soft">{t('ahead.intro')}</p>
          <Button size="lg" onClick={() => setOpen(true)}>
            {t('ahead.start')}
          </Button>
        </div>
      )}
    </Card>
  )
}

function Rule({ freeHours }: { freeHours: number | null }) {
  const t = useT('reservations')
  return (
    <p className="font-medium" data-testid="refund-rule">
      {freeHours === null ? t('ahead.no_refund') : t('ahead.refund_until', { hours: freeHours })}{' '}
      {t('ahead.venue_cancels')}
    </p>
  )
}

function Paid({ token, view }: { token: string; view: OrderAhead }) {
  const t = useT('reservations')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('reservations')
  const { lang } = useI18n()
  const move = useAction(reservationsApi.myOrderTime, {
    refreshes: [reservationsApi.myOrderAhead],
    onDone: () => toast('done', t('ahead.moved')),
  })
  const order = view.order
  if (!order) return null
  const later = (minutes: number) => {
    const readyAt = new Date(Date.parse(order.readyAt ?? view.earliest) + minutes * 60_000).toISOString()
    move.mutate(
      { params: { token }, body: { readyAt } },
      { onError: (error) => toast('error', errorText(error)) },
    )
  }
  return (
    <div className="grid gap-2" data-testid="ahead-paid">
      <p className="font-medium">
        {t('ahead.paid', {
          amount: format.money(order.totalFils),
          time: order.readyAt ? format.time(order.readyAt) : '',
        })}
      </p>
      <ul>
        {order.lines.map((l, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: two lines may read the same
          <li key={i}>
            <bdi>
              {l.qty / 1000} × {lang === 'ar' ? (l.nameAr ?? l.name) : l.name}
            </bdi>
          </li>
        ))}
      </ul>
      <Rule freeHours={view.freeHours} />
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" busy={move.isPending} onClick={() => later(15)}>
          {t('ahead.late', { minutes: 15 })}
        </Button>
        <Button variant="secondary" busy={move.isPending} onClick={() => later(-15)}>
          {t('ahead.sooner', { minutes: 15 })}
        </Button>
      </div>
    </div>
  )
}

function Menu({ token, view }: { token: string; view: OrderAhead }) {
  const t = useT('reservations')
  const format = useFormat()
  const errorText = useErrorText('reservations')
  const { lang } = useI18n()
  const [lines, setLines] = useState<Record<string, Line>>(() =>
    Object.fromEntries(Object.entries(keptPicks(token)).map(([id, qty]) => [id, { qty, picks: {} }])),
  )
  const times = moments(view.earliest, view.latest)
  // In Ramadan, as the fast is broken is what most want.
  const [readyAt, setReadyAt] = useState(view.maghrib ? MAGHRIB : view.earliest)
  const [agreed, setAgreed] = useState(false)
  const [allergyOk, setAllergyOk] = useState(false)
  const send = useAction(reservationsApi.myOrderSend)
  const name = (x: { name: string; nameAr: string | null }) => (lang === 'ar' ? (x.nameAr ?? x.name) : x.name)
  const all = new Map(view.menu.items.map((i) => [i.id, i]))
  // A set menu whose steps ask for more than one dish each is chosen at the table.
  const items = new Map(
    view.menu.items.filter((i) => i.comboSteps.every((step) => step.max === 1)).map((i) => [i.id, i]),
  )
  const chosen = Object.entries(lines).flatMap(([id, line]) => {
    const item = items.get(id)
    return item && line.qty > 0 ? [{ item, line }] : []
  })
  const price = ({ item, line }: { item: Item; line: Line }) => {
    const extra = item.groups
      .flatMap((g) => g.options.filter((o) => line.picks[g.id]?.includes(o.id)))
      .reduce((sum, o) => sum + o.priceFils, 0)
    return (item.priceFils + extra) * line.qty
  }
  const unfinished = chosen.some(
    ({ item, line }) =>
      item.groups.some((g) => (line.picks[g.id]?.length ?? 0) < g.min) ||
      item.comboSteps.some((step) => step.min > 0 && !line.steps?.[step.id]),
  )
  // Alcohol and shisha: the guest says the age, and the ID is seen at the table.
  const ages = chosen
    .flatMap(({ item, line }) => [
      item,
      ...Object.values(line.steps ?? {}).flatMap((id) => all.get(id) ?? []),
    ])
    .flatMap((i) => (i.needsId ? (i.minAge ?? (i.type === 'shisha' ? 18 : 21)) : []))
  const age = ages.length ? Math.max(...ages) : null
  const [oldEnough, setOldEnough] = useState(false)
  // Chosen while booking, but not served at this table or hour.
  const dropped = Object.entries(lines).some(([id, line]) => line.qty > 0 && !items.has(id))
  const warned = send.error instanceof ApiError && send.error.code === 'allergy'
  const put = (id: string, change: Partial<Line>) =>
    setLines((all) => ({ ...all, [id]: { qty: 0, picks: {}, ...all[id], ...change } }))
  const submit = () =>
    send.mutate(
      {
        params: { token },
        body: {
          readyAt: readyAt === MAGHRIB ? (view.maghrib ?? view.earliest) : readyAt,
          ...(readyAt === MAGHRIB ? { atMaghrib: true } : {}),
          acceptRule: true,
          language: lang,
          ...(age && oldEnough ? { confirmedAge: age } : {}),
          lines: chosen.map(({ item, line }) => ({
            menuItemId: item.id,
            qty: line.qty * 1000,
            options: Object.values(line.picks)
              .flat()
              .map((optionId) => ({ optionId, qty: 1 })),
            ...(item.comboSteps.length > 0
              ? {
                  choices: Object.entries(line.steps ?? {}).map(([stepId, menuItemId]) => ({
                    stepId,
                    menuItemId,
                    options: [],
                  })),
                }
              : {}),
            ...(line.note?.trim() ? { note: line.note.trim() } : {}),
            confirmAllergy: allergyOk,
          })),
        },
      },
      { onSuccess: ({ payUrl }) => window.location.assign(payUrl) },
    )

  return (
    <div className="grid gap-4">
      {view.menu.sections.map((section) => (
        <section key={section.id} className="grid gap-2">
          <h3 className="font-semibold">{name(section)}</h3>
          {section.itemIds.flatMap((id) => {
            const item = items.get(id)
            if (!item) return []
            const line = lines[id] ?? { qty: 0, picks: {} }
            return [
              <div key={id} data-dish={item.name} className="grid gap-2 border-b border-line pb-2">
                <div className="flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <p>{name(item)}</p>
                    <p className="text-sm text-ink-soft">
                      {[
                        format.money(item.priceFils),
                        item.allergens.map((a) => t(`ordering:allergen.${a}`)).join(t('list_comma')),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                  {item.soldOut ? (
                    <span className="text-sm text-ink-soft">{t('ahead.sold_out')}</span>
                  ) : item.priced === false || item.soldBy === 'weight' ? (
                    <span className="text-sm text-ink-soft">{t('ahead.at_the_table')}</span>
                  ) : line.qty === 0 ? (
                    <IconButton
                      size="lg"
                      className="bg-brand text-on-brand hover:bg-brand hover:text-on-brand"
                      label={t('ahead.add', { name: name(item) })}
                      onClick={() => put(id, { qty: 1 })}
                    >
                      <Plus className="size-5" aria-hidden />
                    </IconButton>
                  ) : (
                    <>
                      <IconButton
                        size="lg"
                        label={t('ahead.less', { name: name(item) })}
                        onClick={() => put(id, { qty: line.qty - 1 })}
                      >
                        <Minus className="size-4" aria-hidden />
                      </IconButton>
                      <output className="w-6 text-center font-semibold num">{line.qty}</output>
                      <IconButton
                        size="lg"
                        label={t('ahead.more', { name: name(item) })}
                        disabled={line.qty >= 20}
                        onClick={() => put(id, { qty: line.qty + 1 })}
                      >
                        <Plus className="size-4" aria-hidden />
                      </IconButton>
                    </>
                  )}
                </div>
                {line.qty > 0 && (
                  <TextField
                    label={t('ahead.note', { name: name(item) })}
                    maxLength={120}
                    value={line.note ?? ''}
                    onChange={(e) => put(id, { note: e.target.value })}
                  />
                )}
                {line.qty > 0 &&
                  item.comboSteps.map((step) => (
                    <SelectField
                      key={step.id}
                      label={name(step)}
                      value={line.steps?.[step.id] ?? ''}
                      placeholder={t('ahead.choose')}
                      onChange={(e) => put(id, { steps: { ...line.steps, [step.id]: e.target.value } })}
                      options={step.choices.flatMap((c) => {
                        const dish = all.get(c.itemId)
                        if (!dish || dish.soldOut) return []
                        const extra = c.surchargeFils ? ` (+${format.money(c.surchargeFils)})` : ''
                        return [{ value: c.itemId, label: `${name(dish)}${extra}` }]
                      })}
                    />
                  ))}
                {line.qty > 0 &&
                  item.groups.map((g) => (
                    <fieldset key={g.id}>
                      <legend className="text-sm font-medium">{name(g)}</legend>
                      <div className="flex flex-wrap gap-2">
                        {g.options.map((o) => {
                          const picked = line.picks[g.id] ?? []
                          const on = picked.includes(o.id)
                          return (
                            <Button
                              key={o.id}
                              size="sm"
                              variant={on ? 'primary' : 'secondary'}
                              aria-pressed={on}
                              disabled={!on && g.max > 1 && picked.length >= g.max}
                              onClick={() =>
                                put(id, {
                                  picks: {
                                    ...line.picks,
                                    [g.id]: on
                                      ? picked.filter((x) => x !== o.id)
                                      : g.max === 1
                                        ? [o.id]
                                        : [...picked, o.id],
                                  },
                                })
                              }
                            >
                              {name(o)}
                            </Button>
                          )
                        })}
                      </div>
                    </fieldset>
                  ))}
              </div>,
            ]
          })}
        </section>
      ))}
      {dropped && <p role="status">{t('extras.not_here')}</p>}
      <p className="text-sm text-ink-soft">{t('ahead.at_table')}</p>
      <SelectField
        label={t('ahead.ready_at')}
        value={readyAt}
        onChange={(e) => setReadyAt(e.target.value)}
        options={[
          ...(view.maghrib
            ? [{ value: MAGHRIB, label: t('ahead.at_maghrib', { time: format.time(view.maghrib) }) }]
            : []),
          ...times.map((at) => ({ value: at, label: format.time(at) })),
        ]}
      />
      <Rule freeHours={view.freeHours} />
      <CheckboxField label={t('ahead.agree')} checked={agreed} onChange={setAgreed} />
      {age && (
        <div className="grid gap-1">
          <CheckboxField label={t('guest.old_enough', { age })} checked={oldEnough} onChange={setOldEnough} />
          <p className="text-sm text-ink-soft">{t('ahead.id_at_table')}</p>
        </div>
      )}
      {warned && (
        <div className="grid gap-2 rounded-card border-2 border-danger bg-danger-soft p-3">
          <p>{t('ahead.allergy_warning')}</p>
          <CheckboxField label={t('ahead.allergy_ok')} checked={allergyOk} onChange={setAllergyOk} />
        </div>
      )}
      {send.error && !warned && (
        <p role="alert" className="text-danger">
          {errorText(send.error)}
        </p>
      )}
      <Button
        size="lg"
        busy={send.isPending}
        disabled={chosen.length === 0 || unfinished || !agreed || (age !== null && !oldEnough)}
        onClick={submit}
      >
        {t('ahead.pay', { amount: format.money(chosen.reduce((sum, c) => sum + price(c), 0)) })}
      </Button>
    </div>
  )
}
