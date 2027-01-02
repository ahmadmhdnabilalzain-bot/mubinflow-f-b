import {
  type Allergen,
  devicesApi,
  guestsApi,
  NOT_SEATED_REASON,
  type Order,
  type OrderLine,
  orderingApi,
  type PriceAnswers,
  type SellableItem,
  type SellableMenu,
} from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { Ellipsis, ReceiptText, Send, TriangleAlert, UserPlus } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { useHasFeature } from '@/entities/account'
import { useDueText, useFoodWords } from '@/entities/order'
import { useSession } from '@/entities/session'
import { useCustomerDisplay } from '@/features/devices/customer-display'
import { useScanner } from '@/features/devices/use-scanner'
import { Family } from '@/features/guests/family'
import { Owed } from '@/features/guests/promises'
import { keepOrder, noConnection } from '@/features/kept/till-outbox.ts'
import { PackDialog } from '@/features/ordering/pack-dialog.tsx'
import { ApiError, call, useAction } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { cx } from '@/shared/lib/cx'
import { Button, Dialog, LinkButton, useErrorText, useToast } from '@/shared/ui'
import { OrderSpendMeter } from '../nightlife/order-meter.tsx'
import { type AllergyHit, useAllergyQuestion } from './allergy-question.tsx'
import {
  type BasketLine,
  conflictsOf,
  defaultOptions,
  needsChoice,
  newLine,
  stillToSend,
  toRequest,
  useBasket,
} from './basket.ts'
import { BillDialog } from './bill-dialog.tsx'
import { Chip } from './choice-chip.tsx'
import { FindGuest } from './find-guest.tsx'
import { ageAsked, useIdQuestion } from './id-question.tsx'
import { ItemSheet } from './item-sheet.tsx'
import { MenuPane } from './menu-pane.tsx'
import { useOrderAction } from './order-action.ts'
import { LineDialog, MoreDialog } from './order-dialogs.tsx'
import { isAway, PhonePanel } from './phone-panel.tsx'
import { PosHeader } from './pos-header.tsx'
import { PriceQuestion, usePriceQuestion } from './price-moved.tsx'
import { PriceNotice, usePriceWatch } from './price-watch.tsx'
import { useRefusalText } from './refusal.ts'
import { useRepeatRound } from './repeat-round.tsx'
import { suggestionsFor } from './suggest.ts'
import { Suggestions } from './suggestions.tsx'
import { TicketPane } from './ticket-pane.tsx'
import { heldElsewhere, UnsentNote, useNoteUnsent } from './unsent.tsx'
import { useLearned } from './use-learned.ts'

type Sheet = BasketLine & { isNew: boolean }

export function OrderScreen({
  order,
  menu,
  refreshMenu,
}: {
  order: Order
  menu: SellableMenu
  /** Reads the menu again, so that nothing is sent at a price nobody was told. */
  refreshMenu: () => Promise<SellableMenu | undefined>
}) {
  const t = useT('ordering')
  const localName = useLocalName()
  const format = useFormat()
  const words = useFoodWords()
  const dueText = useDueText()
  const toast = useToast()
  const errorText = useErrorText('ordering')
  const refusalText = useRefusalText()
  const [refusal, setRefusal] = useState<{ text: string; lines: BasketLine[] } | null>(null)
  const navigate = useNavigate()
  const basket = useBasket(order.id)
  const items = useMemo(() => new Map(menu.items.map((i) => [i.id, i])), [menu])
  const prices = usePriceWatch(basket, items)
  /** False where a price moved: the notice is on the screen by then. */
  const priced = async () => {
    const fresh = await refreshMenu()
    return !fresh || prices.stillTold(fresh.items)
  }

  const [sheet, setSheet] = useState<Sheet | null>(null)
  const [warning, setWarning] = useState<{
    item: SellableItem
    found: Allergen[]
    confirm: () => void
  } | null>(null)
  const sendQuestion = useAllergyQuestion(t('allergy.send_anyway'))
  const acceptQuestion = useAllergyQuestion()
  const [last, setLast] = useState<string | null>(null)
  const [seat, setSeat] = useState<number | null>(null)
  const [course, setCourse] = useState(0)
  const [hold, setHold] = useState<number[]>([])
  const [rush, setRush] = useState(false)
  const [showTicket, setShowTicket] = useState(false)
  const [more, setMore] = useState(false)
  const [billing, setBilling] = useState(false)
  const [line, setLine] = useState<OrderLine | null>(null)

  const allergies = useMemo(
    () => [...new Set([...order.allergies, ...(order.guest?.allergies.map((a) => a.allergen) ?? [])])],
    [order],
  )
  const seats = Math.max(order.covers ?? 4, 4)
  const open = order.status === 'open'

  // What the server already has leaves the basket: the answer to a send can be lost while the send itself arrived.
  useEffect(() => basket.setLines((all) => stillToSend(all, order.lines)), [order.lines, basket.setLines])

  const id = useIdQuestion(order)
  const nothingHeld = useNoteUnsent(order.id, order.unsent, basket.lines, items)
  const put = (next: BasketLine) => id.ensure(ageAsked([next], items), () => setLast(basket.add(next)))
  /** Adds at once, unless the guest is allergic to something in it. */
  const addChecked = (item: SellableItem, next: BasketLine) => {
    const found = conflictsOf(next, items, allergies)
    if (found.length && !next.confirmAllergy) {
      setWarning({ item, found, confirm: () => put({ ...next, confirmAllergy: true, sawAllergens: found }) })
    } else put(next)
  }
  const pick = (item: SellableItem) => {
    const fresh = newLine({ menuItemId: item.id, options: defaultOptions(item), seat, course })
    if (needsChoice(item)) setSheet({ ...fresh, isNew: true })
    else addChecked(item, fresh)
  }

  // One tap changes one of the items just added, such as oat milk for one of two lattes.
  const lastLine = basket.lines.find((l) => l.key === last)
  const lastItem = lastLine && items.get(lastLine.menuItemId)
  const quick = (lastItem?.soldBy === 'portion' && !lastItem.comboSteps.length ? lastItem.groups : [])
    .flatMap((g) =>
      g.options
        // One that asks a further question is chosen on the sheet.
        .filter((o) => !o.isDefault && !o.soldOut && !o.followUp)
        .map((option) => ({ group: g, option })),
    )
    .slice(0, 8)
  const learned = useLearned(lastLine?.menuItemId)
  const offers = lastLine
    ? suggestionsFor(lastLine.menuItemId, items, {
        learned,
        allergies,
        taken: [
          ...basket.lines.map((l) => l.menuItemId),
          ...order.lines
            .filter((l) => l.state !== 'removed' && l.state !== 'cancelled')
            .map((l) => l.menuItemId),
        ],
      })
    : []
  const applyQuick = ({ group, option }: (typeof quick)[number]) => {
    if (!lastLine || !lastItem) return
    const inGroup = new Set(group.options.map((o) => o.id))
    const has = lastLine.options.some((o) => o.optionId === option.id)
    const others = lastLine.options.filter((o) =>
      group.max === 1 ? !inGroup.has(o.optionId) : o.optionId !== option.id,
    )
    const options = has
      ? others
      : group.max > 1 && others.filter((o) => inGroup.has(o.optionId)).length >= group.max
        ? lastLine.options
        : [...others, { optionId: option.id, qty: 1 }]
    const changed = { ...lastLine, options }
    const found = conflictsOf(changed, items, allergies)
    const next = { ...changed, confirmAllergy: found.length > 0, sawAllergens: found }
    const apply = () => {
      if (lastLine.qty > 1_000) {
        // Other extras are priced afresh: held to the price without them, the till would say a price changed.
        const one = { ...next, key: newId(), qty: 1_000, told: undefined }
        basket.setLines((all) => [
          ...all.map((l) => (l.key === lastLine.key ? { ...l, qty: l.qty - 1_000 } : l)),
          one,
        ])
        setLast(one.key)
      } else setLast(basket.replace(lastLine.key, next))
    }
    // A change that brings in an allergen is confirmed like a new item.
    const before = conflictsOf(lastLine, items, allergies)
    if (found.some((a) => !before.includes(a))) setWarning({ item: lastItem, found, confirm: apply })
    else apply()
  }

  const sent = () => {
    basket.clear()
    nothingHeld()
    setLast(null)
    setHold([])
    setRush(false)
    toast('done', t('ticket.sent'))
    if (order.tableIds.length > 0) navigate('/pos')
  }
  const refreshes = [orderingApi.order, orderingApi.board]
  const add = useAction(orderingApi.addLines, { refreshes, onDone: sent })
  const send = useAction(orderingApi.send, { refreshes, onDone: sent })
  // Kept on the order without going to the kitchen, so that any screen can send it.
  const park = useAction(orderingApi.addLines, {
    refreshes,
    onDone: () => {
      basket.clear()
      nothingHeld()
      setLast(null)
      toast('done', t('common:saved'))
      if (order.tableIds.length > 0) navigate('/pos')
    },
  })
  // The same basket sent twice, after a lost connection, is taken once.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new key for each new content
  const requestKey = useMemo(() => newId(), [basket.lines, hold, rush])

  const moved = usePriceQuestion()
  const drafts = order.lines.filter((l) => l.state === 'draft')
  // "The same again" is one tap while nothing else is being put together.
  const round = useRepeatRound(order, { refreshes, onError: (e) => toast('error', errorText(e)) })
  const again = basket.lines.length === 0 && drafts.length === 0 && order.lines.some((l) => l.sentAt)
  const waiting = basket.lines.length + drafts.length
  /** `hits` are the dishes the person just said yes to. */
  const submit = async (hits?: AllergyHit[], answers: PriceAnswers = {}) => {
    if (basket.lines.length && !(await priced())) return
    const lines = hits
      ? basket.lines.map((l) => {
          const hit = hits.find((h) => h.key === l.key)
          return hit ? { ...l, confirmAllergy: true, sawAllergens: hit.allergens } : l
        })
      : basket.lines
    const onError = (e: unknown) => {
      // No line to the server: kept on this device, said aloud, and sent when the line is back.
      if (noConnection(e) && lines.length) {
        void keepOrder({
          key: requestKey,
          orderId: order.id,
          name: order.tableNames.join(' + ') || `#${order.number}`,
          typed: lines,
          body: { lines: lines.map(toRequest), send: true, holdCourses: hold, rush },
        })
        basket.clear()
        nothingHeld()
        return toast('done', t('kept.sent_later'))
      }
      if (id.ask(e, () => submit(hits, answers))) return
      if (moved.ask(e, (next) => submit(hits, next))) return
      if (!sendQuestion.ask(e, (next) => submit(next, answers)))
        setRefusal({ text: refusalText(e), lines: basket.lines })
    }
    // Only a yes about dishes that were on the order before covers those.
    const confirmAllergy = Boolean(hits?.some((h) => h.lineId))
    if (lines.length) {
      add.mutate(
        {
          params: { id: order.id },
          body: {
            lines: lines.map(toRequest),
            send: true,
            holdCourses: hold,
            rush,
            confirmAllergy,
            ...answers,
          },
          ...(hits ? {} : { requestKey }),
        },
        { onError },
      )
    } else {
      send.mutate(
        { params: { id: order.id }, body: { holdCourses: hold, rush, confirmAllergy, ...answers } },
        { onError },
      )
    }
  }

  const answer = useAction(orderingApi.acceptGuestLines, { refreshes })
  const accept = (confirmAllergy: boolean) =>
    answer.mutate(
      { params: { id: order.id }, body: { accept: true, confirmAllergy } },
      {
        onError: (e) => {
          if (id.ask(e, () => accept(confirmAllergy))) return
          if (!acceptQuestion.ask(e, () => accept(true))) toast('error', errorText(e))
        },
      },
    )
  // Opening the order is seeing what the guest ordered: the bells stop.
  const { mutate: markSeen } = useAction(orderingApi.guestSeen, { refreshes: [orderingApi.board] })
  useEffect(() => {
    if (order.guestNewsAt) markSeen({ params: { id: order.id } })
  }, [order.id, order.guestNewsAt, markSeen])
  const carHere = useAction(orderingApi.updateOrder, { refreshes })
  const fire = useAction(orderingApi.fire, {
    refreshes,
    onDone: () => toast('done', t('ticket.fired')),
  })
  const serve = useAction(orderingApi.serve, { refreshes })
  const [packing, setPacking] = useState(false)
  const hurry = useAction(orderingApi.rush, { refreshes, onDone: () => toast('done', t('ticket.rushed')) })

  const counts = new Map<string, number>()
  for (const l of basket.lines)
    counts.set(l.menuItemId, (counts.get(l.menuItemId) ?? 0) + Math.round(l.qty / 1000) || 1)
  const total = order.totals.totalFils + basket.lines.reduce((s, l) => s + prices.amountOf(l), 0)
  const pending = order.lines.filter((l) => l.state === 'pending').length
  const held = [...new Set(order.lines.filter((l) => l.kitchen === 'held').map((l) => l.course))]
  const holdable = [
    ...new Set([...basket.lines, ...drafts].map((l) => l.course).filter((c) => c >= 1)),
  ].sort()
  const cooking = order.lines.some(
    (l) => l.state === 'sent' && ['held', 'new', 'preparing'].includes(l.kitchen ?? ''),
  )
  const fireCourse = (course?: number, inMinutes?: number) =>
    fire.mutate(
      { params: { id: order.id }, body: { course, inMinutes } },
      { onError: (e) => toast('error', errorText(e)) },
    )
  const title = order.tableNames.length
    ? `${order.tableNames.join(' + ')} · #${order.number}`
    : `#${order.number} · ${order.customerName ?? t(`channel.${order.channel}`)}`

  const { can } = useSession()
  const has = useHasFeature()
  const mayAttach = open && !order.guest && can('guests.find') && has('guests')
  const [finding, setFinding] = useState(false)
  const attach = useAction(
    orderingApi.attachGuest,
    useOrderAction(() => setFinding(false)),
  )
  const attachCard = (number: string) => {
    if (!mayAttach) return
    void call(guestsApi.lookup, { query: { q: number } })
      .then(([guest]) => {
        if (!guest || String(guest.regularNumber) !== number) return toast('error', t('guest.card_unknown'))
        attach.mutate({ params: { id: order.id }, body: { guestId: guest.id } })
      })
      .catch((e) => toast('error', errorText(e)))
  }

  // A barcode from the scanner adds its item, with the weight when a scale label says it.
  const devices = useT('devices')
  useScanner((code) => {
    if (!open) return
    // A guest's own card: their regular number behind "G-".
    const card = /^G-(\d{4,10})$/.exec(code)?.[1]
    if (card) return attachCard(card)
    void call(devicesApi.scanned, { params: { code } })
      .then(({ menuItemId, grams, priceFils }) => {
        const item = items.get(menuItemId)
        if (!item) return toast('error', devices('scan.unknown', { code }))
        const fresh = newLine({ menuItemId, options: defaultOptions(item), seat, course })
        if (grams !== null) return addChecked(item, { ...fresh, qty: grams * 1_000 })
        // A label with a price: the weight that comes to it at the price per kilo, to the thousandth of a gram.
        if (priceFils !== null && item.priceFils > 0) {
          return addChecked(item, { ...fresh, qty: Math.round((priceFils * 1_000_000) / item.priceFils) })
        }
        pick(item)
      })
      .catch((e) =>
        toast(
          'error',
          e instanceof ApiError && e.status === 404 ? devices('scan.unknown', { code }) : errorText(e),
        ),
      )
  })

  useCustomerDisplay({
    mode: !open || total === 0 ? 'idle' : billing ? 'pay' : 'order',
    totalFils: total,
    lines: [
      ...order.lines
        .filter((l) => l.state !== 'removed')
        .map((l) => ({
          name: l.name,
          nameAr: l.nameAr,
          qty: l.qty,
          soldBy: l.soldBy,
          note: null,
          amountFils: l.amountFils,
        })),
      ...basket.lines.map((l) => ({
        name: items.get(l.menuItemId)?.name ?? '',
        nameAr: items.get(l.menuItemId)?.nameAr ?? null,
        qty: l.qty,
        soldBy: items.get(l.menuItemId)?.soldBy ?? 'portion',
        note: null,
        amountFils: prices.amountOf(l),
      })),
    ],
  })

  // A free table tapped by mistake, or a party that got up again before ordering.
  const closeEmpty = useAction(orderingApi.cancelOrder, { onDone: () => navigate('/pos') })
  const nothingYet =
    open &&
    order.tableIds.length > 0 &&
    basket.lines.length === 0 &&
    order.lines.every((l) => l.state === 'removed')

  const ticket = (
    <>
      {nothingYet && (
        <Button
          size="lg"
          variant="secondary"
          className="m-2"
          busy={closeEmpty.isPending}
          onClick={() =>
            closeEmpty.mutate(
              { params: { id: order.id }, body: { reason: NOT_SEATED_REASON, made: false } },
              { onError: (error) => toast('error', errorText(error)) },
            )
          }
        >
          {t('not_seated')}
        </Button>
      )}
      <TicketPane
        amountOf={prices.amountOf}
        order={order}
        basket={basket.lines}
        items={items}
        allergies={allergies}
        onEdit={(l) => setSheet({ ...l, isNew: false })}
        onStep={(l, by) => {
          if (l.qty + by * 1000 <= 0) basket.remove(l.key)
          else basket.replace(l.key, { ...l, qty: l.qty + by * 1000 })
        }}
        onLine={setLine}
      />
    </>
  )
  const sheetItem = sheet && items.get(sheet.menuItemId)
  const select = 'min-h-14 min-w-0 flex-1 rounded-control border border-line bg-surface px-3'

  return (
    <div className="flex h-full flex-col">
      <PosHeader title={title} compact>
        {mayAttach && (
          <Button
            size="lg"
            variant="secondary"
            aria-label={t('guest.add')}
            onClick={() => setFinding(true)}
            icon={<UserPlus className="size-5" aria-hidden />}
          >
            <span className="hidden sm:inline">{t('guest.add')}</span>
          </Button>
        )}
        <Button
          size="lg"
          variant="secondary"
          aria-label={t('bill.title')}
          onClick={() => setBilling(true)}
          icon={<ReceiptText className="size-5" aria-hidden />}
        >
          <span className="hidden sm:inline">{t('bill.title')}</span>
        </Button>
        <Button
          size="lg"
          variant="secondary"
          aria-label={t('more.title')}
          onClick={() => setMore(true)}
          icon={<Ellipsis className="size-5" aria-hidden />}
        >
          <span className="hidden sm:inline">{t('more.title')}</span>
        </Button>
      </PosHeader>
      {order.paymentUnsure && (
        <p role="alert" className="bg-warn-soft px-3 py-2 font-semibold text-warn">
          {t('ticket.payment_unsure')}
        </p>
      )}
      <OrderSpendMeter orderId={order.id} />
      {finding && mayAttach && (
        <Dialog open size="sm" onClose={() => setFinding(false)} title={t('guest.add')}>
          <FindGuest order={order} onDone={() => setFinding(false)} />
        </Dialog>
      )}

      {allergies.length > 0 && (
        <p className="flex items-center gap-2 bg-danger-soft px-4 py-2 font-semibold text-danger">
          <TriangleAlert className="size-5 shrink-0" aria-hidden />
          {t('allergy.table', { allergens: words.allergens(allergies) })}
        </p>
      )}
      {order.guest?.blocked && (
        <p
          role="alert"
          className="flex items-center gap-2 bg-danger-soft px-4 py-2 font-semibold text-danger"
        >
          <TriangleAlert className="size-5 shrink-0" aria-hidden />
          {t('guest.blocked')}
        </p>
      )}
      {heldElsewhere(order.unsent).length > 0 && (
        <p role="status" className="bg-warn-soft px-4 py-1 font-semibold">
          <UnsentNote unsent={order.unsent} className="flex items-center gap-2" />
        </p>
      )}
      {order.dueAt && <p className="border-b border-line px-4 py-1 font-semibold">{dueText(order.dueAt)}</p>}
      {order.handover && (
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-1">
          <p className="me-auto font-semibold">
            {t(`handover.${order.handover}`)}
            {order.car && ` · ${order.car}`}
            {order.carHereAt && ` · ${t('handover.here_badge')}`}
          </p>
          {open && !order.carHereAt && (
            <Button
              size="lg"
              variant="secondary"
              busy={carHere.isPending}
              onClick={() => carHere.mutate({ params: { id: order.id }, body: { carHere: true } })}
            >
              {t('handover.here')}
            </Button>
          )}
        </div>
      )}
      {order.depositFils > 0 && (
        <p className="border-b border-line px-4 py-1 font-semibold">
          {t('deposit.held', { amount: format.money(order.depositFils) })}
        </p>
      )}
      {order.guest && (
        <p className="border-b border-line px-4 py-1 text-sm">
          {order.guest.name}
          {order.guest.vip && ` · ${t('guest.vip')}`}
          {order.guest.note && ` · ${order.guest.note}`}
        </p>
      )}
      {order.guest?.children && order.guest.children.length > 0 && (
        <div className="border-b border-line px-4 py-1 text-sm">
          <Family kids={order.guest.children} />
        </div>
      )}
      {order.guest?.promises && order.guest.promises.length > 0 && (
        <div className="border-b border-line px-4 py-2">
          <Owed promises={order.guest.promises} />
        </div>
      )}
      {order.note && (
        <p className="border-b border-line bg-warn-soft px-4 py-1 whitespace-pre-line">{order.note}</p>
      )}
      {pending > 0 && (
        <div className="flex flex-wrap items-center gap-2 bg-warn-soft px-4 py-2">
          <p className="me-auto font-semibold">{t('guest.waiting', { count: pending })}</p>
          <Button size="lg" onClick={() => accept(false)}>
            {t('guest.accept')}
          </Button>
          <Button
            size="lg"
            variant="secondary"
            onClick={() =>
              answer.mutate(
                { params: { id: order.id }, body: { accept: false } },
                { onError: (e) => toast('error', errorText(e)) },
              )
            }
          >
            {t('guest.refuse')}
          </Button>
        </div>
      )}
      {order.checks.some((c) => c.reopened) && (
        <div role="status" className="flex flex-wrap items-center gap-2 bg-warn-soft px-4 py-2">
          <p className="me-auto font-semibold">{t('reopened.banner')}</p>
          {order.checks
            .filter((c) => c.reopened)
            .map((c) => (
              <LinkButton key={c.id} to={`/pos/pay/${c.id}`} size="lg">
                {t('payments:pay.now')}
              </LinkButton>
            ))}
        </div>
      )}
      {order.changedAfterBill && <p className="bg-warn-soft px-4 py-1 text-sm">{t('bill.changed')}</p>}
      {!open && <p className="bg-sunken px-4 py-2 font-medium">{t(`status.${order.status}`)}</p>}
      {order.payBy && (
        <p role="status" className="bg-warn-soft px-4 py-2 font-medium">
          {t('order.awaiting_payment', { time: format.time(order.payBy) })}
        </p>
      )}

      {open && isAway(order) && (
        <PhonePanel
          order={order}
          onAdd={(lines) => {
            for (const line of lines) basket.add(line)
          }}
        />
      )}

      <div className="flex min-h-0 flex-1">
        <div className={cx('min-w-0 flex-1 flex-col', showTicket ? 'hidden md:flex' : 'flex')}>
          {open && (
            <>
              <div className="flex gap-2 px-2 pt-2">
                <select
                  aria-label={t('seat.label')}
                  className={select}
                  value={seat ?? ''}
                  onChange={(e) => setSeat(e.target.value ? Number(e.target.value) : null)}
                >
                  <option value="">{t('seat.none')}</option>
                  {Array.from({ length: seats }, (_, i) => i + 1).map((n) => (
                    <option key={n} value={n}>
                      {t('seat.number', { seat: n })}
                    </option>
                  ))}
                </select>
                <select
                  aria-label={t('course.label')}
                  className={select}
                  value={course}
                  onChange={(e) => setCourse(Number(e.target.value))}
                >
                  {[0, 1, 2, 3].map((c) => (
                    <option key={c} value={c}>
                      {t(`course.${c}`)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="min-h-0 flex-1">
                <MenuPane menu={menu} items={items} counts={counts} onPick={pick} />
              </div>
            </>
          )}
          {open && <Suggestions dishes={offers} onPick={pick} />}
          {quick.length > 0 && lastItem && (
            <fieldset className="flex min-w-0 gap-2 overflow-x-auto border-t border-line bg-surface p-2">
              <legend className="sr-only">{t('ticket.change_last', { name: localName(lastItem) })}</legend>
              <span className="self-center whitespace-nowrap px-1 text-sm text-ink-soft" aria-hidden>
                {localName(lastItem)}
              </span>
              {quick.map((q) => (
                <Chip
                  key={q.option.id}
                  on={Boolean(lastLine?.options.some((o) => o.optionId === q.option.id))}
                  onClick={() => applyQuick(q)}
                >
                  <span className="whitespace-nowrap">{localName(q.option)}</span>
                </Chip>
              ))}
            </fieldset>
          )}
        </div>
        <aside
          aria-label={t('ticket.title')}
          className={cx(
            'min-h-0 overflow-y-auto border-line bg-surface md:block md:w-[22rem] md:border-s lg:w-[26rem]',
            showTicket ? 'block flex-1' : 'hidden',
          )}
        >
          {ticket}
        </aside>
      </div>

      {packing && <PackDialog orderId={order.id} onClose={() => setPacking(false)} />}
      <footer className="grid gap-2 border-t border-line bg-surface p-2">
        <PriceNotice watch={prices} lines={basket.lines} items={items} />
        {refusal?.lines === basket.lines && (
          <p role="alert" className="rounded-card bg-warn-soft p-3 font-semibold">
            {refusal.text}
          </p>
        )}
        {open &&
          (held.length > 0 ||
            holdable.length > 0 ||
            cooking ||
            order.lines.some((l) => l.kitchen === 'ready')) && (
            <div className="flex flex-wrap gap-2">
              {order.lines.some((l) => l.kitchen === 'ready') && (
                <Button
                  size="lg"
                  variant="secondary"
                  onClick={() =>
                    serve.mutate(
                      { params: { id: order.id } },
                      // A bag that was not checked yet is checked now, then handed over.
                      {
                        onError: (e) =>
                          e instanceof ApiError && e.code === 'pack_check'
                            ? setPacking(true)
                            : toast('error', errorText(e)),
                      },
                    )
                  }
                >
                  {t('ticket.served')}
                </Button>
              )}
              {held.flatMap((c) => [
                <Button key={c} size="lg" variant="secondary" onClick={() => fireCourse(c)}>
                  {t('ticket.fire', { course: t(`course.${c}`) })}
                </Button>,
                <Button key={`later-${c}`} size="lg" variant="quiet" onClick={() => fireCourse(c, 10)}>
                  {t('ticket.fire_in', { course: t(`course.${c}`), count: 10 })}
                </Button>,
              ])}
              {held.length > 1 && (
                <Button size="lg" variant="secondary" onClick={() => fireCourse()}>
                  {t('ticket.fire_all')}
                </Button>
              )}
              {cooking && (
                <Button
                  size="lg"
                  variant="secondary"
                  onClick={() =>
                    hurry.mutate(
                      { params: { id: order.id } },
                      { onError: (e) => toast('error', errorText(e)) },
                    )
                  }
                >
                  {t('ticket.rush_sent')}
                </Button>
              )}
              {holdable.map((c) => (
                <Chip
                  key={`hold-${c}`}
                  on={hold.includes(c)}
                  onClick={() => setHold(hold.includes(c) ? hold.filter((x) => x !== c) : [...hold, c])}
                >
                  {t('ticket.hold', { course: t(`course.${c}`) })}
                </Chip>
              ))}
            </div>
          )}
        {/* Wraps: on a narrow phone these do not fit in one row, and Send must never be pushed off the screen. */}
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button
            size="lg"
            variant="secondary"
            className="md:hidden"
            aria-pressed={showTicket}
            onClick={() => setShowTicket(!showTicket)}
          >
            {showTicket
              ? t('ticket.menu')
              : t('ticket.show', {
                  count: basket.lines.length + order.lines.filter((l) => l.state !== 'removed').length,
                })}
          </Button>
          <p className="me-auto px-2">
            <span className="block text-sm text-ink-soft">{t('ticket.total')}</span>
            <span className="text-lg font-semibold num">{format.money(total)}</span>
          </p>
          {open && (
            <>
              {again && (
                <Button size="lg" variant="secondary" busy={round.busy} onClick={round.run}>
                  {t('more.repeat')}
                </Button>
              )}
              {waiting > 0 && (
                <Chip on={rush} tone="danger" onClick={() => setRush(!rush)}>
                  {t('ticket.rush')}
                </Chip>
              )}
              {basket.lines.length > 0 && (
                <Button
                  size="lg"
                  variant="quiet"
                  busy={park.isPending}
                  disabled={prices.changes.length > 0}
                  onClick={async () => {
                    if (!(await priced())) return
                    park.mutate(
                      { params: { id: order.id }, body: { lines: basket.lines.map(toRequest), send: false } },
                      {
                        onError: (e) => setRefusal({ text: refusalText(e), lines: basket.lines }),
                      },
                    )
                  }}
                >
                  {t('ticket.save_unsent')}
                </Button>
              )}
              <Button
                size="lg"
                className="min-w-32"
                disabled={waiting === 0 || prices.changes.length > 0}
                busy={add.isPending || send.isPending}
                onClick={() => void submit()}
                icon={<Send className="size-5 rtl:-scale-x-100" aria-hidden />}
              >
                {t('ticket.send')}
              </Button>
            </>
          )}
        </div>
      </footer>

      {round.dialog}
      {sheet && sheetItem && (
        <ItemSheet
          item={sheetItem}
          items={items}
          line={sheet}
          allergies={allergies}
          seats={seats}
          onClose={() => setSheet(null)}
          onSave={(next) => {
            if (sheet.isNew) put(next)
            else id.ensure(ageAsked([next], items), () => basket.replace(sheet.key, next))
            setSheet(null)
          }}
          onRemove={
            sheet.isNew
              ? undefined
              : () => {
                  basket.remove(sheet.key)
                  setSheet(null)
                }
          }
        />
      )}
      {warning && (
        <Dialog
          open
          size="sm"
          onClose={() => setWarning(null)}
          title={t('allergy.title')}
          footer={
            <>
              <Button size="lg" variant="secondary" onClick={() => setWarning(null)}>
                {t('allergy.leave')}
              </Button>
              <Button
                size="lg"
                variant="danger"
                onClick={() => {
                  warning.confirm()
                  setWarning(null)
                }}
              >
                {t('sheet.add_anyway')}
              </Button>
            </>
          }
        >
          <p className="text-lg font-semibold text-danger">
            {localName(warning.item)}: {t('allergy.contains', { allergens: words.allergens(warning.found) })}
          </p>
        </Dialog>
      )}
      {id.dialog}
      {sendQuestion.dialog}
      {acceptQuestion.dialog}
      {line && <LineDialog order={order} line={line} onClose={() => setLine(null)} />}
      {more && (
        <MoreDialog order={order} basketEmpty={basket.lines.length === 0} onClose={() => setMore(false)} />
      )}
      {billing && <BillDialog order={order} unsent={basket.lines.length} onClose={() => setBilling(false)} />}
      <PriceQuestion question={moved} />
    </div>
  )
}
