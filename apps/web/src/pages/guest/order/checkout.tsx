import type { Allergen, GuestFulfilment, GuestMenu, GuestShopInfo, GuestState } from '@mubinflow/contracts'
import { allGroups, areaAt, hasShape, mentionsAllergy, newId, type Point } from '@mubinflow/core'
import { useEffect, useRef, useState } from 'react'
import { api } from './api.ts'
import { type Chosen, cartLines, cartTotal, lineTotal, withBag } from './cart.ts'
import { ChargeRows } from './charge-rows.tsx'
import { notices, priced } from './charges.ts'
import { useOnline } from './offline.tsx'
import { problemText, useText } from './text.ts'
import { Button, cx, Field, Problem, Sheet } from './ui.tsx'

function describe(
  menu: GuestMenu,
  line: Chosen,
  name: (x: { name: string; nameAr: string | null }) => string,
) {
  const items = new Map(menu.items.map((i) => [i.id, i]))
  const item = items.get(line.input.menuItemId)
  const options = (dish: typeof item, picked: Chosen['input']['options']) =>
    (picked ?? []).flatMap((p) => {
      const found = allGroups(dish?.groups ?? [])
        .flatMap((g) => g.options)
        .find((o) => o.id === p.optionId)
      return found ? [(p.qty ?? 1) > 1 ? `${p.qty}× ${name(found)}` : name(found)] : []
    })
  const parts = (line.input.choices ?? []).flatMap((c) => {
    const dish = items.get(c.menuItemId)
    return dish ? [name(dish), ...options(dish, c.options)] : []
  })
  return { title: item ? name(item) : '', details: [...options(item, line.input.options), ...parts] }
}

/** A moment as the phone's own date and time box writes it. */
const localTime = (at: Date) =>
  new Date(at.getTime() - at.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
const localNow = (minutes: number) => localTime(new Date(Date.now() + minutes * 60_000))

/** Pick-up or delivery, when, and for whom. Only the online shop asks. */
function useFulfilment(shop: GuestShopInfo | null) {
  const saved = JSON.parse(localStorage.getItem('mf.guest.me') ?? '{}') as Partial<
    Record<'name' | 'phone' | 'address', string>
  >
  // The venue's public page asks first, and says here what was chosen.
  const chosen = new URLSearchParams(location.search).get('way')
  const [kind, setKind] = useState<'pickup' | 'delivery'>(
    shop?.pickup === false || (chosen === 'delivery' && shop?.delivery) ? 'delivery' : 'pickup',
  )
  const [zone, setZone] = useState(shop?.zones[0]?.name ?? '')
  const [form, setForm] = useState({
    name: saved.name ?? '',
    phone: saved.phone ?? '',
    address: saved.address ?? '',
  })
  const [later, setLater] = useState('')
  const [point, setPoint] = useState<GuestFulfilment['location']>(null)
  const area = kind === 'delivery' ? shop?.zones.find((z) => z.name === zone) : undefined
  const fee = area?.feeFils ?? 0
  const leadMinutes = (shop?.leadMinutes ?? 0) + (area?.extraMinutes ?? 0)
  return {
    kind,
    leadMinutes,
    setKind,
    zone,
    setZone,
    form,
    setForm,
    later,
    setLater,
    fee,
    point,
    /** The area their position is in is chosen for them. */
    locate(at: NonNullable<GuestFulfilment['location']>) {
      setPoint(at)
      const found = areaAt(shop?.zones ?? [], shop?.location ?? null, at)
      if (found) setZone(found.name)
    },
    value(): GuestFulfilment | undefined {
      if (!shop) return undefined
      localStorage.setItem('mf.guest.me', JSON.stringify(form))
      return {
        kind,
        name: form.name.trim(),
        phone: form.phone.trim(),
        at: later ? new Date(later).toISOString() : null,
        ...(kind === 'delivery' ? { zone, address: form.address.trim(), location: point } : {}),
      }
    },
    ready:
      !shop ||
      (form.name.trim() !== '' && form.phone.trim().length >= 7 && (shop.closed !== 'hours' || later !== '')),
  }
}

export function Cart({
  menu,
  cart,
  state,
  shop,
  kiosk,
  allergies,
  onChange,
  onSent,
  onPartly,
  onStale,
  onEdit,
  onClose,
}: {
  menu: GuestMenu
  cart: Chosen[]
  state: GuestState
  shop: GuestShopInfo | null
  kiosk: boolean
  /** Told on this phone for this visit, with their yes. */
  allergies: readonly Allergen[]
  onChange: (cart: Chosen[]) => void
  onSent: (sent: { orderNumber: number; waiting: boolean; payBy: string | null }) => void
  /** Part of the basket had arrived already: ask what is left. */
  onPartly: () => void
  /** A price was refused: the menu on this page is to be asked for again. */
  onStale: () => void
  /** Open a line's dish again to change extras, things left off or the note. */
  onEdit: (line: Chosen) => void
  onClose: () => void
}) {
  const x = useText()
  const [note, setNote] = useState('')
  const [healthConsent, setHealthConsent] = useState(false)
  // A note about an allergy says something about health, so it has a yes of its own.
  // Allergies picked from the list were agreed to there: the box is only for one written in a note.
  const aboutHealth =
    !allergies.length && [note, ...cart.map((l) => l.input.note ?? '')].some(mentionsAllergy)
  const [name, setName] = useState(state.name ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const fulfilment = useFulfilment(shop)
  const [code, setCode] = useState('')
  // What the server says the code is worth. Typing something else asks again.
  const [offer, setOffer] = useState<{
    code: string
    percentBp: number
    minOrderFils: number
    amountFils?: number | null | undefined
  } | null>(null)
  const applyCode = async () => {
    setError(null)
    setOffer(null)
    try {
      setOffer({ code: code.trim(), ...(await api.checkOffer(code.trim())) })
    } catch (e) {
      setError(e)
    }
  }
  const online = useOnline()
  useEffect(() => {
    if (online) setError((e: unknown) => ((e as { code?: string } | null)?.code === 'network' ? null : e))
  }, [online])
  // The same key for the same order, so that a second tap on a slow connection orders nothing twice.
  const key = useRef({ body: '', key: '' })
  // What the server compares with, so that a changed price is shown before it is sent.
  const goods = cartTotal(menu, cart) + fulfilment.fee
  const figures = priced(cartLines(menu, cart), state.charges, fulfilment.fee)
  const total = figures.totalFils
  // A time asked for can have its own price: the server says it, and the next tap agrees to it.
  const asked = JSON.stringify([cart.map((l) => l.input), fulfilment.value()])
  const [told, setTold] = useState<{ asked: string; fils: number } | null>(null)
  const agreed = told?.asked === asked ? told.fils : null
  const bagItemId = shop?.notice.bagItemId
  const bag = menu.items.find((i) => i.id === bagItemId && !i.soldOut)
  const payFirst = shop?.payFirst[fulfilment.kind] ?? false
  const charges = notices(state.charges).map(([key, values]) => x.t(key, values))

  const send = async (confirmAllergy = false) => {
    setBusy(true)
    setError(null)
    const way = fulfilment.value()
    const body = {
      lines: cart.map((l) => ({
        ...l.input,
        key: l.key,
        ...(confirmAllergy ? { confirmAllergy: true } : {}),
      })),
      ...(note.trim() ? { note: note.trim() } : {}),
      ...(name.trim() && !shop ? { name: name.trim() } : {}),
      ...(way ? { fulfilment: way } : {}),
      ...(shop && code.trim() ? { offerCode: code.trim() } : {}),
      expectedFils: agreed ?? goods,
      // One yes covers allergies picked from the list and an allergy written in a note.
      ...(allergies.length || (aboutHealth && healthConsent) ? { allergyConsent: true as const } : {}),
      ...(allergies.length ? { allergies: [...allergies] } : {}),
    }
    const text = JSON.stringify(body)
    if (key.current.body !== text) key.current = { body: text, key: newId() }
    try {
      onSent(await api.send(body, key.current.key))
    } catch (e) {
      setError(e)
      setBusy(false)
      if ((e as { code?: string }).code === 'already_sent') onPartly()
      if ((e as { code?: string }).code === 'price_changed') {
        const fils = (e as { details?: { fils?: number } }).details?.fils
        if (fils !== undefined) setTold({ asked, fils })
        onStale()
      }
      // The next time with room is put in the box, so that one more tap takes it.
      const full = e as { code?: string; details?: { at?: string } }
      if (full.code === 'slot_full' && full.details?.at)
        fulfilment.setLater(localTime(new Date(full.details.at)))
    }
  }
  const allergy = (error as { code?: string } | null)?.code === 'allergy'

  return (
    <Sheet
      title={x.t('cart.title')}
      onClose={onClose}
      footer={
        <div className="grid gap-2">
          <Problem>{error ? problemText(x, error) : null}</Problem>
          {agreed !== null && <p role="status">{x.t('price_for_time', { amount: x.money(agreed) })}</p>}
          {allergy && (
            <Button look="secondary" wide onClick={() => send(true)}>
              {x.t('allergy_send')}
            </Button>
          )}
          <Button
            wide
            disabled={busy || cart.length === 0 || !fulfilment.ready || (aboutHealth && !healthConsent)}
            onClick={() => send()}
          >
            {x.t(payFirst ? 'send.pay' : shop ? 'send.shop' : kiosk ? 'send.kiosk' : 'send.table', {
              amount: x.money(total),
            })}
          </Button>
        </div>
      }
    >
      <div className="grid gap-4">
        <ul className="grid gap-3">
          {cart.map((line) => {
            const { title, details } = describe(menu, line, x.name)
            const change = (qty: number) =>
              onChange(
                qty === 0
                  ? cart.filter((l) => l.key !== line.key)
                  : cart.map((l) =>
                      l.key === line.key ? { ...l, input: { ...l.input, qty: qty * 1000 } } : l,
                    ),
              )
            const qty = line.input.qty / 1000
            return (
              <li key={line.key} className="flex items-start gap-3 border-b border-line pb-3">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{title}</p>
                  {details.length > 0 && (
                    <p className="text-sm text-ink-soft">{details.join(x.t('list_comma'))}</p>
                  )}
                  {line.input.note && <p className="text-sm italic">{line.input.note}</p>}
                  <p className="num">{x.money(lineTotal(menu, line))}</p>
                  <Button
                    look="quiet"
                    className="px-0"
                    aria-label={x.t('edit_dish', { name: title })}
                    onClick={() => onEdit(line)}
                  >
                    {x.t('edit')}
                  </Button>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    look="secondary"
                    aria-label={x.t('less_of', { name: title })}
                    onClick={() => change(qty - 1)}
                  >
                    −
                  </Button>
                  <span className="num">{qty}</span>
                  <Button
                    look="secondary"
                    aria-label={x.t('more_of', { name: title })}
                    disabled={qty >= 20}
                    onClick={() => change(qty + 1)}
                  >
                    +
                  </Button>
                </div>
              </li>
            )
          })}
        </ul>
        <Field area label={x.t('order_note')} value={note} onChange={setNote} maxLength={300} />
        {aboutHealth && (
          <label className="flex min-h-12 items-start gap-3">
            <input
              type="checkbox"
              className="mt-1 size-5"
              checked={healthConsent}
              onChange={(e) => setHealthConsent(e.target.checked)}
            />
            <span>{x.t('health.agree')}</span>
          </label>
        )}
        {shop ? (
          <>
            {shop.pickup && shop.delivery && (
              <fieldset className="grid grid-cols-2 gap-2">
                <legend className="mb-1 font-semibold">{x.t('way.how')}</legend>
                {(['pickup', 'delivery'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={fulfilment.kind === k}
                    onClick={() => fulfilment.setKind(k)}
                    className={cx(
                      'min-h-12 rounded-control border font-semibold',
                      fulfilment.kind === k ? 'border-brand bg-brand text-on-brand' : 'border-line',
                    )}
                  >
                    {x.t(`way.${k}`)}
                  </button>
                ))}
              </fieldset>
            )}
            <Field
              label={x.t('your_name')}
              autoComplete="name"
              value={fulfilment.form.name}
              onChange={(v) => fulfilment.setForm({ ...fulfilment.form, name: v })}
              maxLength={80}
            />
            <Field
              label={x.t('phone')}
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              ltr
              value={fulfilment.form.phone}
              onChange={(v) => fulfilment.setForm({ ...fulfilment.form, phone: v })}
              maxLength={20}
            />
            {fulfilment.kind === 'delivery' && (
              <>
                <label className="grid gap-1 text-sm font-medium">
                  {x.t('way.area')}
                  <select
                    value={fulfilment.zone}
                    onChange={(e) => fulfilment.setZone(e.target.value)}
                    className="min-h-12 rounded-control border border-line bg-surface px-2 text-base"
                  >
                    {shop.zones.map((z) => (
                      <option key={z.name} value={z.name}>
                        {x.t('way.zone', {
                          name: x.name(z),
                          fee: x.money(z.feeFils),
                          min: x.money(z.minOrderFils),
                        })}
                      </option>
                    ))}
                  </select>
                </label>
                {shop.zones.some(hasShape) && (
                  <WhereAmI
                    shop={shop}
                    point={fulfilment.point ?? null}
                    onFound={(at) => fulfilment.locate(at)}
                  />
                )}
                <Field
                  area
                  label={x.t('way.address')}
                  value={fulfilment.form.address}
                  onChange={(v) => fulfilment.setForm({ ...fulfilment.form, address: v })}
                  maxLength={200}
                />
              </>
            )}
            <label className="grid gap-1 text-sm font-medium">
              {x.t('way.when')}
              <input
                type="datetime-local"
                min={localNow(fulfilment.leadMinutes)}
                value={fulfilment.later}
                onChange={(e) => fulfilment.setLater(e.target.value)}
                className="min-h-12 rounded-control border border-line bg-surface px-2 text-base"
              />
              <span className="font-normal text-ink-soft">
                {x.t('way.when_hint', { count: fulfilment.leadMinutes })}
              </span>
            </label>
          </>
        ) : (
          <Field
            label={x.t(kiosk ? 'your_name' : 'your_name_optional')}
            value={name}
            onChange={setName}
            maxLength={30}
          />
        )}
        {shop && (
          <div className="grid gap-1">
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <Field label={x.t('offer.code')} ltr value={code} onChange={setCode} maxLength={20} />
              </div>
              <Button look="secondary" disabled={code.trim().length < 4} onClick={applyCode}>
                {x.t('offer.apply')}
              </Button>
            </div>
            {offer && offer.code === code.trim() && (
              <p role="status" className="text-sm font-medium">
                {offer.amountFils
                  ? x.t('offer.off_amount', { amount: x.money(offer.amountFils) })
                  : x.t('offer.off', { percent: offer.percentBp / 100 })}
                {offer.minOrderFils > 0 && ` ${x.t('offer.min', { amount: x.money(offer.minOrderFils) })}`}
              </p>
            )}
          </div>
        )}
        {payFirst && <p className="font-medium">{x.t('pay_first.note')}</p>}
        {kiosk && (
          <p className="font-medium">{x.t(state.counterFirst ? 'kiosk.counter_first' : 'kiosk.counter')}</p>
        )}
        {bag && (
          <label className="flex min-h-14 items-center gap-3">
            <input
              type="checkbox"
              className="size-6"
              checked={cart.some((l) => l.input.menuItemId === bag.id)}
              onChange={(e) => onChange(withBag(cart, bag.id, e.target.checked))}
            />
            <span>{x.t('bag.add', { amount: x.money(bag.priceFils) })}</span>
          </label>
        )}
        {charges.length > 0 && <p className="text-sm text-ink-soft">{charges.join(' · ')}</p>}
        {cart.length > 0 && (
          // Each part as a sum before the order is confirmed (Cabinet Resolution 66/2023).
          <dl className="grid gap-1 border-t border-line pt-2">
            <div className="flex justify-between gap-3">
              <dt>{x.t('checkout.food')}</dt>
              <dd className="num">{x.money(cartTotal(menu, cart))}</dd>
            </div>
            {fulfilment.fee > 0 && (
              <div className="flex justify-between gap-3">
                <dt>{x.t('checkout.delivery_fee')}</dt>
                <dd className="num">{x.money(fulfilment.fee)}</dd>
              </div>
            )}
            <ChargeRows linesFils={goods} totals={figures} />
            <div className="flex justify-between gap-3 font-bold">
              <dt>{x.t('bill.total')}</dt>
              <dd className="num">{x.money(total)}</dd>
            </div>
            {figures.vatFils > 0 && (
              <div className="flex justify-between gap-3 text-sm text-ink-soft">
                <dt>{x.t('bill.vat_of_it')}</dt>
                <dd className="num">{x.money(figures.vatFils)}</dd>
              </div>
            )}
          </dl>
        )}
      </div>
    </Sheet>
  )
}

/** The phone's own position, to see which area it is in. Asked for only when pressed. */
function WhereAmI({
  shop,
  point,
  onFound,
}: {
  shop: GuestShopInfo
  point: Point | null
  onFound: (at: Point) => void
}) {
  const x = useText()
  const [state, setState] = useState<'idle' | 'looking' | 'refused'>('idle')
  const ask = () => {
    setState('looking')
    navigator.geolocation.getCurrentPosition(
      (found) => {
        setState('idle')
        onFound({ lat: found.coords.latitude, lng: found.coords.longitude })
      },
      () => setState('refused'),
      { enableHighAccuracy: true, timeout: 15_000 },
    )
  }
  const reached = point && areaAt(shop.zones, shop.location, point)
  return (
    <div className="grid gap-1">
      <Button look="secondary" wide disabled={state === 'looking'} onClick={ask}>
        {x.t('way.locate')}
      </Button>
      {state === 'refused' && <Problem>{x.t('way.no_location')}</Problem>}
      {point && (
        <p role="status" className="text-sm font-medium">
          {reached ? x.t('way.reached', { area: x.name(reached) }) : x.t('way.not_reached')}
        </p>
      )}
    </div>
  )
}
