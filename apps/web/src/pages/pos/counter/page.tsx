import {
  type Allergen,
  catalogApi,
  devicesApi,
  type GuestCard,
  guestsApi,
  orderingApi,
  type SellableItem,
  type SellableMenu,
} from '@mubinflow/contracts'
import { Minus, Plus, TriangleAlert, UserRound, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { useHasFeature } from '@/entities/account'
import { useFoodWords } from '@/entities/order'
import { useSession } from '@/entities/session'
import { type AllergyHit, useAllergyQuestion } from '@/features/ordering/allergy-question.tsx'
import {
  type BasketLine,
  conflictsOf,
  defaultOptions,
  needsChoice,
  newLine,
  toRequest,
  useBasket,
} from '@/features/ordering/basket.ts'
import { BasketDetails } from '@/features/ordering/basket-details.tsx'
import { ageAsked, useIdQuestion } from '@/features/ordering/id-question.tsx'
import { ItemSheet } from '@/features/ordering/item-sheet.tsx'
import { MenuPane } from '@/features/ordering/menu-pane.tsx'
import { PriceNotice, usePriceWatch } from '@/features/ordering/price-watch.tsx'
import { useRefusalText } from '@/features/ordering/refusal.ts'
import { suggestionsFor } from '@/features/ordering/suggest.ts'
import { Suggestions } from '@/features/ordering/suggestions.tsx'
import { useNoteUnsent } from '@/features/ordering/unsent.tsx'
import { useLearned } from '@/features/ordering/use-learned.ts'
import { WordsDialog } from '@/features/ordering/words-dialog.tsx'
import { TillHeader } from '@/features/payments/till-header.tsx'
import { CupName } from '@/features/segments/cup-name.tsx'
import { call, useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { askServer } from '@/shared/lib/ask-server.ts'
import { useSingleRun } from '@/shared/lib/use-single-run.ts'
import {
  Button,
  Dialog,
  ErrorState,
  IconButton,
  Loading,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

/** Tap, pay, next: the coffee bar. The order is made when the cashier asks for the money. */
export default function CounterPage() {
  const t = useT('payments')
  const menu = useApi(catalogApi.sellableMenu, { query: { channel: 'counter' }, live: ['catalog'] })
  if (menu.data)
    return <Counter menu={menu.data} refreshMenu={() => askServer(async () => (await menu.refetch()).data)} />
  return (
    <div className="flex h-full flex-col">
      <TillHeader title={t('nav.counter')} />
      {menu.error ? <ErrorState error={menu.error} onRetry={() => menu.refetch()} /> : <Loading />}
    </div>
  )
}

const COUNTER_ORDER = 'mf.counter.order'

type Sheet = BasketLine & { isNew: boolean }

function Counter({
  menu,
  refreshMenu,
}: {
  menu: SellableMenu
  /** Reads the menu again, so that no money is taken at a price nobody was told. */
  refreshMenu: () => Promise<SellableMenu | undefined>
}) {
  const t = useT('payments')
  const ordering = useT('ordering')
  const localName = useLocalName()
  const format = useFormat()
  const words = useFoodWords()
  const { can, branch } = useSession()
  const toast = useToast()
  const errorText = useRefusalText()
  // Said in the basket, above the buttons, where it stays until the sale changes.
  const [refusal, setRefusal] = useState<{ text: string; lines: BasketLine[] } | null>(null)
  const navigate = useNavigate()
  const basket = useBasket('counter')
  const items = useMemo(() => new Map(menu.items.map((i) => [i.id, i])), [menu])
  // So that a spare till can carry the sale on.
  const nothingHeld = useNoteUnsent(null, [], basket.lines, items)
  const [guest, setGuest] = useState<GuestCard | null>(null)
  const [finding, setFinding] = useState(false)
  const [sheet, setSheet] = useState<Sheet | null>(null)
  const [saying, setSaying] = useState(false)
  // Dishes understood from words, waiting to go into the sale one by one.
  const [heard, setHeard] = useState<BasketLine[]>([])
  const [warning, setWarning] = useState<{ found: Allergen[]; confirm: () => void } | null>(null)
  const [busy, run] = useSingleRun()
  // Kept when sending fails, also over a reload, so that trying again finds the order the items are already on.
  const opened = useRef<string | null>(localStorage.getItem(COUNTER_ORDER))
  const remember = (id: string | null) => {
    opened.current = id
    if (id) localStorage.setItem(COUNTER_ORDER, id)
    else localStorage.removeItem(COUNTER_ORDER)
  }
  const id = useIdQuestion(null)
  const question = useAllergyQuestion()
  // Kept like the basket, so that a look at another screen does not lose it.
  const [cupName, setCupName] = useStored('mf.counter.cup')
  const pagers = useApi(devicesApi.buzzers)
  const [buzzer, setBuzzer] = useState('')
  const handOut = async (id: string) => {
    if (buzzer) await call(devicesApi.giveBuzzer, { params: { id }, body: { number: Number(buzzer) } })
  }

  const allergies = useMemo(() => guest?.allergies.map((a) => a.allergen) ?? [], [guest])
  const prices = usePriceWatch(basket, items)
  const total = basket.lines.reduce((sum, line) => sum + prices.amountOf(line), 0)
  /** False where a price moved: the notice is on the screen by then. */
  const priced = async () => {
    const fresh = await refreshMenu()
    return !fresh || prices.stillTold(fresh.items)
  }
  const counts = new Map<string, number>()
  for (const l of basket.lines) counts.set(l.menuItemId, (counts.get(l.menuItemId) ?? 0) + l.qty / 1_000)

  const addChecked = (next: BasketLine) => {
    const found = conflictsOf(next, items, allergies)
    if (found.length && !next.confirmAllergy) {
      setWarning({ found, confirm: () => basket.add({ ...next, confirmAllergy: true, sawAllergens: found }) })
    } else basket.add(next)
  }
  const pick = (item: SellableItem) => {
    const fresh = newLine({ menuItemId: item.id, options: defaultOptions(item) })
    if (needsChoice(item)) setSheet({ ...fresh, isNew: true })
    else addChecked(fresh)
  }
  // One at a time, so that a dish still to be chosen, or an allergy warning, is not run over by the next.
  // biome-ignore lint/correctness/useExhaustiveDependencies: it moves on only when the queue or what blocks it changes
  useEffect(() => {
    const [next, ...rest] = heard
    if (!next || sheet || warning) return
    setHeard(rest)
    const item = items.get(next.menuItemId)
    if (!item) return
    if (needsChoice(item, next.options)) setSheet({ ...next, isNew: true })
    else addChecked(next)
  }, [heard, sheet, warning])
  // After the last dish tapped.
  const latest = basket.lines.at(-1)
  const learned = useLearned(latest?.menuItemId)
  const offers = latest
    ? suggestionsFor(latest.menuItemId, items, {
        learned,
        allergies,
        taken: basket.lines.map((l) => l.menuItemId),
      })
    : []
  const step = (line: BasketLine, by: number) => {
    if (line.qty + by <= 0) basket.remove(line.key)
    else basket.replace(line.key, { ...line, qty: line.qty + by })
  }

  /** Kept as an order on the tables screen, where any till can pick it up again. */
  const hold = () =>
    run(async () => {
      if (!(await priced())) return
      try {
        if (!opened.current)
          remember((await call(orderingApi.openOrder, { body: { channel: 'counter' } })).id)
        const path = { params: { id: opened.current as string } }
        if (guest) await call(orderingApi.attachGuest, { ...path, body: { guestId: guest.id } })
        // Before it is sent, so that the cup labels are made with it.
        if (cupName.trim())
          await call(orderingApi.updateOrder, { ...path, body: { customerName: cupName.trim() } })
        await handOut(path.params.id)
        const order = await call(orderingApi.addLines, {
          ...path,
          body: { lines: basket.lines.map(toRequest), send: false },
        })
        const done = () => {
          basket.clear()
          nothingHeld()
          remember(null)
          setGuest(null)
          setCupName('')
          setBuzzer('')
          toast('done', t('counter.held', { number: order.number }))
        }
        // A held sale may be paid without being sent again, so the ID is asked for now.
        id.ensure(ageAsked(basket.lines, items), done, order.id)
      } catch (error) {
        setRefusal({ text: errorText(error), lines: basket.lines })
      }
    })

  /** `hits` are the dishes the cashier just said yes to. */
  const pay = (hits?: AllergyHit[]) =>
    run(async () => {
      if (!(await priced())) return
      const lines = basket.lines.map((l) => {
        const hit = hits?.find((h) => h.key === l.key)
        return toRequest(hit ? { ...l, confirmAllergy: true, sawAllergens: hit.allergens } : l)
      })
      try {
        // An order that was paid or cancelled meanwhile is not added to.
        if (opened.current) {
          const before = await call(orderingApi.order, { params: { id: opened.current } }).catch(() => null)
          if (before?.status !== 'open') remember(null)
        }
        if (!opened.current)
          remember((await call(orderingApi.openOrder, { body: { channel: 'counter' } })).id)
        const path = { params: { id: opened.current as string } }
        if (guest) await call(orderingApi.attachGuest, { ...path, body: { guestId: guest.id } })
        // Before it is sent, so that the cup labels are made with it.
        if (cupName.trim())
          await call(orderingApi.updateOrder, { ...path, body: { customerName: cupName.trim() } })
        await handOut(path.params.id)
        const order = await call(orderingApi.addLines, {
          ...path,
          body: { lines, send: true, confirmAllergy: Boolean(hits?.some((h) => h.lineId)) },
        })
        basket.clear()
        nothingHeld()
        remember(null)
        setCupName('')
        setBuzzer('')
        const check = order.checks.find((c) => c.status === 'open')
        if (check) navigate(`/pos/pay/${check.id}`)
      } catch (error) {
        if (id.ask(error, () => void pay(hits), opened.current ?? undefined)) return
        if (!question.ask(error, (yes) => void pay(yes)))
          setRefusal({ text: errorText(error), lines: basket.lines })
      }
    })

  return (
    <div className="flex h-full flex-col">
      <TillHeader title={t('nav.counter')} />
      {/* A phone is too low to share: there the screen scrolls, so that the whole sale can be read back. */}
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] grid-rows-[1fr_auto] max-md:flex max-md:flex-col max-md:overflow-y-auto lg:grid-cols-[minmax(0,1fr)_24rem] lg:grid-rows-1">
        <div className="min-h-0 max-md:h-[50dvh] max-md:shrink-0">
          <MenuPane
            menu={menu}
            items={items}
            counts={counts}
            onPick={pick}
            onDone={basket.lines.length > 0 && prices.changes.length === 0 ? () => void pay() : undefined}
          />
        </div>
        <section
          aria-label={t('counter.basket')}
          className="flex max-h-[50dvh] min-h-0 flex-col border-t border-line bg-surface max-md:max-h-none max-md:shrink-0 lg:max-h-none lg:border-s lg:border-t-0"
        >
          <GuestBar guest={guest} onFind={() => setFinding(true)} onRemove={() => setGuest(null)} />
          {/* On a phone the sale comes first, right under the menu. */}
          <div className="border-b border-line p-2 max-md:order-1">
            <Button size="lg" variant="secondary" className="w-full" onClick={() => setSaying(true)}>
              {ordering('words.title')}
            </Button>
          </div>
          <ul className="min-h-0 flex-1 overflow-y-auto px-2">
            {basket.lines.length === 0 && (
              <li className="p-4 text-center text-ink-soft">{t('counter.empty')}</li>
            )}
            {basket.lines.map((line) => {
              const item = items.get(line.menuItemId)
              if (!item) return null
              return (
                <li key={line.key} className="flex items-center gap-1 border-b border-line py-1">
                  <button
                    type="button"
                    className="min-h-14 min-w-0 flex-1 text-start"
                    onClick={() => setSheet({ ...line, isNew: false })}
                  >
                    <span className="block font-medium">{localName(item)}</span>
                    <BasketDetails line={line} items={items} allergies={allergies} showStandard />
                    <span className="text-sm text-ink-soft num">{format.amount(prices.amountOf(line))}</span>
                  </button>
                  <IconButton size="lg" label={ordering('sheet.less')} onClick={() => step(line, -1_000)}>
                    <Minus className="size-5" aria-hidden />
                  </IconButton>
                  <span className="min-w-6 text-center text-lg font-semibold num">
                    {format.number(line.qty / 1_000)}
                  </span>
                  <IconButton size="lg" label={ordering('sheet.more')} onClick={() => step(line, 1_000)}>
                    <Plus className="size-5" aria-hidden />
                  </IconButton>
                </li>
              )
            })}
          </ul>
          <Suggestions dishes={offers} onPick={pick} />
          {(pagers.data?.available || branch.venueTypes.includes('cafe')) && (
            <div className="grid gap-2 border-t border-line p-2 max-md:order-2">
              <CupName value={cupName} onChange={setCupName} />
              {pagers.data?.available && (
                <TextField
                  label={t('counter.buzzer')}
                  inputMode="numeric"
                  dir="ltr"
                  maxLength={3}
                  value={buzzer}
                  onChange={(e) => setBuzzer(e.target.value.replace(/\D/g, ''))}
                />
              )}
            </div>
          )}
          {/* On a phone this stays in view while the sale above it scrolls. */}
          <div className="grid gap-2 border-t border-line bg-surface p-2 max-md:sticky max-md:bottom-0 max-md:order-3 max-md:grid-cols-2">
            <div className="col-span-full empty:hidden">
              <PriceNotice watch={prices} lines={basket.lines} items={items} />
            </div>
            {refusal?.lines === basket.lines && (
              <p role="alert" className="col-span-full rounded-card bg-warn-soft p-3 font-semibold">
                {refusal.text}
              </p>
            )}
            <p className="col-span-full flex justify-between px-1 text-xl font-semibold">
              <span>{t('counter.total')}</span>
              <span className="num">{format.money(total)}</span>
            </p>
            <Button
              size="lg"
              className="only-of-type:col-span-full"
              busy={busy}
              disabled={basket.lines.length === 0 || prices.changes.length > 0}
              onClick={() => void pay()}
            >
              {t('counter.pay')}
            </Button>
            {can('ordering.take_orders') && (
              <Button
                size="lg"
                variant="secondary"
                disabled={busy || basket.lines.length === 0 || prices.changes.length > 0}
                onClick={() => void hold()}
              >
                {t('counter.hold')}
              </Button>
            )}
          </div>
        </section>
      </div>

      {saying && (
        <WordsDialog
          items={items}
          onClose={() => setSaying(false)}
          onAdd={(lines) => {
            setHeard(lines)
            setSaying(false)
          }}
        />
      )}
      {sheet && items.get(sheet.menuItemId) && (
        <ItemSheet
          item={items.get(sheet.menuItemId) as SellableItem}
          items={items}
          line={sheet}
          allergies={allergies}
          seats={0}
          onClose={() => setSheet(null)}
          onSave={(saved) => {
            const { isNew: _, ...line } = saved as Sheet
            if (sheet.isNew) addChecked(line)
            else basket.replace(line.key, line)
            setSheet(null)
          }}
          onRemove={() => {
            basket.remove(sheet.key)
            setSheet(null)
          }}
        />
      )}
      <Dialog
        open={warning !== null}
        onClose={() => setWarning(null)}
        title={t('counter.allergy_title')}
        footer={
          <>
            <Button size="lg" variant="secondary" onClick={() => setWarning(null)}>
              {t('common:cancel')}
            </Button>
            <Button
              size="lg"
              variant="danger"
              onClick={() => {
                warning?.confirm()
                setWarning(null)
              }}
            >
              {t('counter.allergy_add')}
            </Button>
          </>
        }
      >
        <p className="flex items-center gap-2 text-lg font-semibold text-danger">
          <TriangleAlert className="size-6" aria-hidden />
          {words.allergens(warning?.found ?? [])}
        </p>
      </Dialog>
      {id.dialog}
      {question.dialog}
      {finding && (
        <FindGuest
          onClose={() => setFinding(false)}
          onPick={(found) => {
            setGuest(found)
            setFinding(false)
          }}
        />
      )}
    </div>
  )
}

/** Who is buying, and what must not go in their cup. */
function GuestBar({
  guest,
  onFind,
  onRemove,
}: {
  guest: GuestCard | null
  onFind: () => void
  onRemove: () => void
}) {
  const localName = useLocalName()
  const t = useT('payments')
  const words = useFoodWords()
  const { can } = useSession()
  const has = useHasFeature()
  if (!can('guests.find') || !has('guests')) return null
  if (!guest) {
    return (
      <div className="p-2 max-md:order-1">
        <Button
          size="lg"
          variant="secondary"
          className="w-full"
          icon={<UserRound className="size-5" aria-hidden />}
          onClick={onFind}
        >
          {t('counter.guest')}
        </Button>
      </div>
    )
  }
  return (
    <div className="grid gap-1 border-b border-line p-2">
      <div className="flex items-center justify-between gap-2">
        <p className="font-semibold">{guest.name}</p>
        <IconButton size="lg" label={t('counter.guest_remove')} onClick={onRemove}>
          <X className="size-5" aria-hidden />
        </IconButton>
      </div>
      {guest.allergies.length > 0 && (
        <p className="flex items-center gap-2 rounded-control bg-danger-soft p-2 font-semibold text-danger">
          <TriangleAlert className="size-5 shrink-0" aria-hidden />
          {words.allergens(guest.allergies.map((a) => a.allergen))}
        </p>
      )}
      {guest.stamps.map((card) => (
        <p
          key={card.name}
          className={
            card.have >= card.need ? 'rounded-control bg-brand-soft p-2 font-semibold' : 'text-sm num'
          }
        >
          {card.have >= card.need
            ? t('counter.stamps_ready', { name: localName(card) })
            : t('counter.stamps', { name: localName(card), have: card.have, need: card.need })}
        </p>
      ))}
      {guest.note && <p className="text-sm">{guest.note}</p>}
    </div>
  )
}

/** A word kept on this device until it is cleared. */
function useStored(key: string): [string, (value: string) => void] {
  const [value, setValue] = useState(() => localStorage.getItem(key) ?? '')
  const store = (next: string) => {
    if (next) localStorage.setItem(key, next)
    else localStorage.removeItem(key)
    setValue(next)
  }
  return [value, store]
}

/** A first-time guest, added without leaving the sale. */
function NewGuest({ typed, onPick }: { typed: string; onPick: (guest: GuestCard) => void }) {
  const t = useT('payments')
  const toast = useToast()
  const errorText = useErrorText('guests')
  // Digits typed into the search are the phone number, words the name.
  const isPhone = /^[+\d][\d\s-]{6,}$/.test(typed)
  const [name, setName] = useState(isPhone ? '' : typed)
  const [phone, setPhone] = useState(isPhone ? typed : '')
  const create = useAction(guestsApi.create, { refreshes: [guestsApi.lookup] })
  const add = () =>
    create.mutate(
      { body: { name: name.trim(), phones: phone.trim() ? [phone.trim()] : [] } },
      {
        onSuccess: async () => {
          const found = await call(guestsApi.lookup, { query: { q: phone.trim() || name.trim() } })
          const guest = found.find((g) => g.name === name.trim())
          if (guest) onPick(guest)
        },
        onError: (e) => toast('error', errorText(e)),
      },
    )
  return (
    <div className="grid gap-3 border-t border-line pt-3">
      <h3 className="font-semibold">{t('counter.guest_new')}</h3>
      <TextField label={t('counter.guest_name')} value={name} onChange={(e) => setName(e.target.value)} />
      <TextField
        label={t('counter.guest_phone')}
        type="tel"
        dir="ltr"
        value={phone}
        onChange={(e) => setPhone(e.target.value)}
      />
      <Button size="lg" busy={create.isPending} disabled={!name.trim()} onClick={add}>
        {t('counter.guest_add')}
      </Button>
    </div>
  )
}

/** By phone, name or regular number. One tap opens it, one picks the guest. */
function FindGuest({ onClose, onPick }: { onClose: () => void; onPick: (guest: GuestCard) => void }) {
  const t = useT('payments')
  const { can } = useSession()
  const [q, setQ] = useState('')
  const found = useApi(guestsApi.lookup, { query: { q: q.trim() }, enabled: q.trim().length >= 2 })
  return (
    <Dialog open onClose={onClose} title={t('counter.guest')}>
      <div className="grid gap-3">
        <TextField
          label={t('counter.guest_search')}
          value={q}
          autoFocus
          autoComplete="off"
          onChange={(e) => setQ(e.target.value)}
        />
        <ul className="grid gap-2">
          {(found.data ?? []).map((g) => (
            <li key={g.id} className="grid">
              <Button size="lg" variant="secondary" onClick={() => onPick(g)}>
                {g.name} · <span className="num">{g.phoneEnd ?? g.regularNumber}</span>
              </Button>
            </li>
          ))}
        </ul>
        {found.data?.length === 0 && (
          <>
            <p className="text-ink-soft">{t('counter.guest_none')}</p>
            {can('guests.edit') && <NewGuest key={q.trim()} typed={q.trim()} onPick={onPick} />}
          </>
        )}
      </div>
    </Dialog>
  )
}
