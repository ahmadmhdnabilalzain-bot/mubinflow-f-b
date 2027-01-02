import { Allergen, floorApi, guestsApi, type Order, type OrderLine, orderingApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { type ReactNode, useState } from 'react'
import { useNavigate } from 'react-router'
import { useHasFeature } from '@/entities/account'
import { useQtyText } from '@/entities/order'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  Dialog,
  MoneyField,
  SelectField,
  TextArea,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'
import { useAllergyQuestion } from './allergy-question.tsx'
import { Chip, Stepper } from './choice-chip.tsx'
import { ReasonField } from './reason-field.tsx'

const REFRESH = [orderingApi.order, orderingApi.board]

/** One action of the order, with its result told the same way everywhere. */
function useOrderAction(onDone: () => void) {
  const toast = useToast()
  const errorText = useErrorText('ordering')
  return {
    refreshes: REFRESH,
    onDone,
    onError: (e: unknown) => toast('error', errorText(e)),
  }
}

/** Whether the food was already made: it decides whether stock counts it as waste. */
function MadeField({ value, onChange }: { value: boolean | null; onChange: (made: boolean) => void }) {
  const t = useT('ordering')
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-2 font-semibold">{t('cancel.made_question')}</legend>
      <div className="flex gap-2">
        <Chip on={value === true} onClick={() => onChange(true)}>
          {t('cancel.made_yes')}
        </Chip>
        <Chip on={value === false} onClick={() => onChange(false)}>
          {t('cancel.made_no')}
        </Chip>
      </div>
    </fieldset>
  )
}

function DiscountForm({ order, line, onDone }: { order: Order; line: OrderLine | null; onDone: () => void }) {
  const t = useT('ordering')
  const format = useFormat()
  const action = useOrderAction(onDone)
  const add = useAction(orderingApi.addDiscount, action)
  const remove = useAction(orderingApi.removeDiscount, action)
  const current = order.discounts.find((d) => d.lineId === (line?.id ?? null))
  const [kind, setKind] = useState<'percent' | 'amount' | 'free'>('percent')
  const [percent, setPercent] = useState('')
  const [amount, setAmount] = useState<number | null>(null)
  const [reason, setReason] = useState('')
  const value = kind === 'percent' ? Math.round(Number(percent) * 100) : kind === 'amount' ? (amount ?? 0) : 0
  const ready = reason.trim() && (kind === 'free' || value > 0) && (kind !== 'percent' || value <= 10_000)
  return (
    <div className="grid gap-4">
      {current && (
        <div className="flex flex-wrap items-center gap-2 rounded-card bg-info-soft p-3">
          <p className="me-auto">
            {t(`discount.${current.kind}`)}
            {current.kind === 'percent' && ` ${format.percent(current.value)}`}
            {current.kind === 'amount' && ` ${format.money(current.value)}`} · {current.reason} ·{' '}
            {current.givenBy}
          </p>
          <Button
            variant="secondary"
            size="lg"
            onClick={() => remove.mutate({ params: { id: current.id } }, { onError: action.onError })}
          >
            {t('discount.remove')}
          </Button>
        </div>
      )}
      <fieldset className="flex flex-wrap gap-2">
        <legend className="mb-2 font-semibold">{line ? t('discount.line') : t('discount.order')}</legend>
        {(['percent', 'amount', 'free'] as const).map((k) => (
          <Chip key={k} on={kind === k} onClick={() => setKind(k)}>
            {t(`discount.${k}`)}
          </Chip>
        ))}
      </fieldset>
      {kind === 'percent' && (
        <TextField
          label={t('discount.percent_value')}
          inputMode="decimal"
          dir="ltr"
          value={percent}
          onChange={(e) => setPercent(e.target.value.replace(/[^\d.]/g, '').slice(0, 5))}
        />
      )}
      {kind === 'amount' && (
        <MoneyField label={t('discount.amount_value')} value={amount} onChange={setAmount} />
      )}
      <ReasonField kind="discount" value={reason} onChange={setReason} />
      <Button
        size="lg"
        disabled={!ready}
        busy={add.isPending}
        onClick={() =>
          add.mutate(
            {
              params: { id: order.id },
              body: { lineId: line?.id ?? null, kind, value, reason: reason.trim() },
            },
            { onError: action.onError },
          )
        }
      >
        {t('discount.give')}
      </Button>
    </div>
  )
}

/** Another price for this dish. Somebody who may not is asked for a manager's PIN. */
function PriceForm({ line, onDone }: { line: OrderLine; onDone: () => void }) {
  const t = useT('ordering')
  const action = useOrderAction(onDone)
  const save = useAction(orderingApi.setPrice, action)
  const [price, setPrice] = useState<number | null>(line.unitPriceFils)
  const [reason, setReason] = useState('')
  return (
    <div className="grid gap-3">
      <MoneyField label={t('price.each')} value={price} onChange={setPrice} />
      <TextField
        label={t('price.why')}
        value={reason}
        maxLength={200}
        onChange={(e) => setReason(e.target.value)}
      />
      <Button
        size="lg"
        disabled={price === null || price === line.unitPriceFils || !reason.trim()}
        busy={save.isPending}
        onClick={() =>
          price !== null &&
          save.mutate(
            { params: { id: line.id }, body: { unitPriceFils: price, reason: reason.trim() } },
            { onError: action.onError },
          )
        }
      >
        {t('price.change')}
      </Button>
    </div>
  )
}

/** Who the dish is for. Saved at once. */
function SeatPicker({ order, line }: { order: Order; line: OrderLine }) {
  const t = useT('ordering')
  const toast = useToast()
  const errorText = useErrorText('ordering')
  const save = useAction(orderingApi.setSeat, { refreshes: REFRESH })
  const [seat, setSeat] = useState(line.seat)
  const choose = (next: number | null) => {
    setSeat(next)
    save.mutate(
      { params: { id: line.id }, body: { seat: next } },
      { onError: (e) => toast('error', errorText(e)) },
    )
  }
  const seats = Math.max(order.covers ?? 4, 4)
  return (
    <fieldset className="flex flex-wrap gap-2">
      <legend className="mb-2 font-semibold">{t('seat.label')}</legend>
      <Chip on={seat === null} onClick={() => choose(null)}>
        {t('seat.none')}
      </Chip>
      {Array.from({ length: seats }, (_, i) => i + 1).map((n) => (
        <Chip key={n} on={seat === n} onClick={() => choose(n)}>
          {n}
        </Chip>
      ))}
    </fieldset>
  )
}

/** What can be done with one item that is already on the order. */
export function LineDialog({ order, line, onClose }: { order: Order; line: OrderLine; onClose: () => void }) {
  const t = useT('ordering')
  const localName = useLocalName()
  const qtyText = useQtyText()
  const { can } = useSession()
  const action = useOrderAction(onClose)
  const remove = useAction(orderingApi.removeLine, action)
  const cancel = useAction(orderingApi.cancelLine, action)
  const [view, setView] = useState<'cancel' | 'discount' | 'price'>('cancel')
  const [reason, setReason] = useState('')
  const [made, setMade] = useState<boolean | null>(null)
  const count = Math.round(line.qty / 1000)
  const [qty, setQty] = useState(count)
  const sent = line.state === 'sent'
  return (
    <Dialog open onClose={onClose} title={`${qtyText(line)} ${localName(line)}`}>
      <div className="grid gap-5">
        {can('ordering.discount') && line.state !== 'pending' && (
          <div className="flex gap-2">
            <Chip on={view === 'cancel'} onClick={() => setView('cancel')}>
              {sent ? t('cancel.item') : t('sheet.remove')}
            </Chip>
            <Chip on={view === 'discount'} onClick={() => setView('discount')}>
              {t('discount.title')}
            </Chip>
            <Chip on={view === 'price'} onClick={() => setView('price')}>
              {t('price.title')}
            </Chip>
          </div>
        )}
        {view === 'price' && <PriceForm line={line} onDone={onClose} />}
        {line.state !== 'cancelled' && <SeatPicker order={order} line={line} />}
        {view === 'discount' && <DiscountForm order={order} line={line} onDone={onClose} />}
        {view === 'cancel' && sent && (
          <>
            {line.soldBy === 'portion' && count > 1 && (
              <Stepper
                value={qty}
                onChange={setQty}
                max={count}
                label={t('cancel.how_many')}
                less={t('sheet.less')}
                more={t('sheet.more')}
              />
            )}
            <ReasonField kind="cancel" value={reason} onChange={setReason} />
            <MadeField value={made} onChange={setMade} />
            <Button
              size="lg"
              variant="danger"
              disabled={!reason.trim() || made === null}
              busy={cancel.isPending}
              onClick={() =>
                cancel.mutate(
                  {
                    params: { id: line.id },
                    body: {
                      reason: reason.trim(),
                      made: made === true,
                      ...(qty < count ? { qty: qty * 1000 } : {}),
                    },
                  },
                  { onError: action.onError },
                )
              }
            >
              {t('cancel.item')}
            </Button>
          </>
        )}
        {view === 'cancel' && !sent && (
          <Button
            size="lg"
            variant="danger"
            onClick={() => remove.mutate({ params: { id: line.id } }, { onError: action.onError })}
          >
            {t('sheet.remove')}
          </Button>
        )}
      </div>
    </Dialog>
  )
}

type Step = 'details' | 'tables' | 'move' | 'waiter' | 'discount' | 'deposit' | 'cancel'

/** The dishes whose price in the new lines differs from what the table was last charged for them. */
function repricedLines(before: readonly OrderLine[], after: readonly OrderLine[]) {
  const seen = new Set(before.map((l) => l.id))
  const last = new Map(before.filter((l) => l.sentAt).map((l) => [l.menuItemId, l.unitPriceFils]))
  return after.flatMap((l) => {
    const wasFils = last.get(l.menuItemId)
    return seen.has(l.id) || wasFils === undefined || wasFils === l.unitPriceFils
      ? []
      : [{ name: l.name, nameAr: l.nameAr, wasFils, nowFils: l.unitPriceFils }]
  })
}

/** The things done to a whole order, less often than adding to it. */
export function MoreDialog({
  order,
  basketEmpty,
  onClose,
}: {
  order: Order
  basketEmpty: boolean
  onClose: () => void
}) {
  const t = useT('ordering')
  const { can } = useSession()
  const [step, setStep] = useState<Step | null>(null)
  const action = useOrderAction(onClose)
  const toast = useToast()
  const localName = useLocalName()
  const format = useFormat()
  const repeat = useAction(orderingApi.repeatRound, {
    ...action,
    onDone: (next) => {
      // The round is priced as the menu is now. Whoever takes it has to tell the table.
      for (const change of repricedLines(order.lines, next.lines)) {
        toast(
          'done',
          t('more.repriced', {
            name: localName(change),
            was: format.money(change.wasFils),
            now: format.money(change.nowFils),
          }),
        )
      }
      action.onDone()
    },
  })
  const question = useAllergyQuestion()
  const usual = useAction(orderingApi.repeatLastVisit, action)
  const repeatUsual = (confirmAllergy: boolean) =>
    usual.mutate(
      { params: { id: order.id }, body: { confirmAllergy } },
      {
        onError: (e) => {
          if (!question.ask(e, () => repeatUsual(true))) action.onError(e)
        },
      },
    )
  const repeatRound = (confirmAllergy: boolean) =>
    repeat.mutate(
      { params: { id: order.id }, body: { confirmAllergy } },
      {
        onError: (e) => {
          if (!question.ask(e, () => repeatRound(true))) action.onError(e)
        },
      },
    )
  const askBill = useAction(orderingApi.askBill, action)
  const open = order.status === 'open'
  const choices: [Step, boolean][] = [
    ['details', open],
    ['tables', open && order.channel === 'waiter'],
    ['move', open && order.lines.some((l) => l.state !== 'removed' && l.state !== 'cancelled')],
    ['waiter', open],
    ['discount', open && can('ordering.discount')],
    ['deposit', open && !order.practice && can('payments.take')],
    ['cancel', open],
  ]
  const pages: Record<Step, ReactNode> = {
    details: <DetailsForm order={order} onDone={onClose} />,
    tables: <TablesForm order={order} onDone={onClose} />,
    move: <MoveForm order={order} onDone={onClose} />,
    waiter: <WaiterForm order={order} onDone={onClose} />,
    discount: <DiscountForm order={order} line={null} onDone={onClose} />,
    deposit: <DepositForm order={order} onDone={onClose} />,
    cancel: <CancelForm order={order} onDone={onClose} />,
  }
  return (
    <Dialog open onClose={onClose} title={step ? t(`more.${step}`) : t('more.title')}>
      {step ? (
        pages[step]
      ) : (
        <div className="grid gap-2">
          {open && order.lines.some((l) => l.sentAt) && basketEmpty && (
            <Button size="lg" variant="secondary" onClick={() => repeatRound(false)}>
              {t('more.repeat')}
            </Button>
          )}
          {open && order.guest && basketEmpty && !order.lines.some((l) => l.state !== 'removed') && (
            <Button size="lg" variant="secondary" onClick={() => repeatUsual(false)}>
              {t('more.usual')}
            </Button>
          )}
          {open && !order.billAskedAt && (
            <Button
              size="lg"
              variant="secondary"
              onClick={() => askBill.mutate({ params: { id: order.id } }, { onError: action.onError })}
            >
              {t('more.bill_asked')}
            </Button>
          )}
          {choices
            .filter(([, shown]) => shown)
            .map(([key]) => (
              <Button key={key} size="lg" variant="secondary" onClick={() => setStep(key)}>
                {t(`more.${key}`)}
              </Button>
            ))}
        </div>
      )}
      {question.dialog}
    </Dialog>
  )
}

/** Finds a regular by name, phone or number and puts them on the order. */
function FindGuest({ order, onDone }: { order: Order; onDone: () => void }) {
  const t = useT('ordering')
  const action = useOrderAction(onDone)
  const attach = useAction(orderingApi.attachGuest, action)
  const [q, setQ] = useState('')
  const found = useApi(guestsApi.lookup, { query: { q }, enabled: q.trim().length > 1, keepPrevious: true })
  return (
    <div className="grid gap-2">
      <TextField label={t('guest.find')} type="search" value={q} onChange={(e) => setQ(e.target.value)} />
      {q.trim().length > 1 &&
        found.data?.map((g) => (
          <Button
            key={g.id}
            size="lg"
            variant="secondary"
            disabled={attach.isPending}
            onClick={() =>
              attach.mutate(
                { params: { id: order.id }, body: { guestId: g.id } },
                { onError: action.onError },
              )
            }
          >
            <bdi>{g.name}</bdi>
            <bdi className="text-ink-soft num">{g.phoneEnd ? `…${g.phoneEnd}` : g.regularNumber}</bdi>
          </Button>
        ))}
    </div>
  )
}

/** A time as a date and time field wants it, on this screen's own clock. */
const localTime = (iso: string | null): string => {
  if (!iso) return ''
  const at = new Date(iso)
  return new Date(at.getTime() - at.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}

function DetailsForm({ order, onDone }: { order: Order; onDone: () => void }) {
  const t = useT('ordering')
  const { can } = useSession()
  const has = useHasFeature()
  const action = useOrderAction(onDone)
  const update = useAction(orderingApi.updateOrder, action)
  // Only what was changed here is saved, so another screen's changes stay.
  const [opened] = useState(order)
  const [covers, setCovers] = useState(order.covers ?? 0)
  const [note, setNote] = useState(order.note ?? '')
  const [name, setName] = useState(order.customerName ?? '')
  const [leaveBy, setLeaveBy] = useState(localTime(order.leaveBy))
  const [added, setAdded] = useState<Allergen[]>([])
  const [removed, setRemoved] = useState<Allergen[]>([])
  const allergies = [...new Set([...order.allergies, ...added])].filter((a) => !removed.includes(a))
  const toggle = (a: Allergen) => {
    const on = allergies.includes(a)
    setAdded(on ? added.filter((x) => x !== a) : [...added, a])
    setRemoved(on ? [...removed, a] : removed.filter((x) => x !== a))
  }
  return (
    <div className="grid gap-4">
      {!order.guest && can('guests.find') && has('guests') && <FindGuest order={order} onDone={onDone} />}
      <p className="font-semibold">{t('details.covers')}</p>
      <Stepper
        value={covers}
        onChange={setCovers}
        min={0}
        max={500}
        label={t('details.covers')}
        less={t('sheet.less')}
        more={t('sheet.more')}
      />
      <fieldset className="flex flex-wrap gap-2">
        <legend className="mb-2 font-semibold">{t('details.allergies')}</legend>
        {Allergen.options.map((a) => (
          <Chip key={a} tone="danger" on={allergies.includes(a)} onClick={() => toggle(a)}>
            {t(`allergen.${a}`)}
          </Chip>
        ))}
      </fieldset>
      <TextField label={t('customer.name')} value={name} onChange={(e) => setName(e.target.value)} />
      {order.tableIds.length > 0 && (
        <TextField
          label={t('customer.leave_by')}
          type="datetime-local"
          value={leaveBy}
          onChange={(e) => setLeaveBy(e.target.value)}
        />
      )}
      <TextArea
        label={t('details.note')}
        value={note}
        maxLength={4000}
        onChange={(e) => setNote(e.target.value)}
      />
      <Button
        size="lg"
        busy={update.isPending}
        onClick={() =>
          update.mutate(
            {
              params: { id: order.id },
              body: {
                ...(covers !== (opened.covers ?? 0) ? { covers: covers || null } : {}),
                ...(name !== (opened.customerName ?? '') ? { customerName: name || null } : {}),
                ...(leaveBy !== localTime(opened.leaveBy)
                  ? { leaveBy: leaveBy ? new Date(leaveBy).toISOString() : null }
                  : {}),
                ...(note !== (opened.note ?? '') ? { note: note || null, noteWas: opened.note } : {}),
                allergies: added,
                removeAllergies: removed,
              },
            },
            { onError: action.onError },
          )
        }
      >
        {t('common:save')}
      </Button>
    </div>
  )
}

function useOtherOrders() {
  const tables = useApi(floorApi.listTables)
  const board = useApi(orderingApi.board)
  return { tables: tables.data ?? [], orders: board.data?.orders ?? [] }
}

/** Moves the party, or pushes tables together. */
function TablesForm({ order, onDone }: { order: Order; onDone: () => void }) {
  const t = useT('ordering')
  const action = useOrderAction(onDone)
  const move = useAction(orderingApi.setTables, action)
  const { tables, orders } = useOtherOrders()
  const [chosen, setChosen] = useState(order.tableIds)
  const taken = new Set(orders.filter((o) => o.id !== order.id).flatMap((o) => o.tableIds))
  return (
    <div className="grid gap-4">
      <p className="text-ink-soft">{t('tables.choose')}</p>
      <div className="flex flex-wrap gap-2">
        {tables.map((table) => (
          <Chip
            key={table.id}
            disabled={taken.has(table.id)}
            on={chosen.includes(table.id)}
            onClick={() =>
              setChosen(
                chosen.includes(table.id) ? chosen.filter((x) => x !== table.id) : [...chosen, table.id],
              )
            }
          >
            {table.name}
          </Chip>
        ))}
      </div>
      <Button
        size="lg"
        disabled={chosen.length === 0}
        busy={move.isPending}
        onClick={() =>
          move.mutate({ params: { id: order.id }, body: { tableIds: chosen } }, { onError: action.onError })
        }
      >
        {t('tables.move')}
      </Button>
    </div>
  )
}

/** Moves chosen items to another table's order, which also merges two orders. */
function MoveForm({ order, onDone }: { order: Order; onDone: () => void }) {
  const t = useT('ordering')
  const localName = useLocalName()
  const qtyText = useQtyText()
  const navigate = useNavigate()
  const action = useOrderAction(onDone)
  const move = useAction(orderingApi.moveLines, {
    ...action,
    onDone: (result) => {
      onDone()
      if (result.from.status !== 'open') navigate(`/pos/order/${result.to.id}`)
    },
  })
  const { tables, orders } = useOtherOrders()
  const [lines, setLines] = useState<string[]>([])
  const [target, setTarget] = useState<{ toTableId?: string; toOrderId?: string } | null>(null)
  const question = useAllergyQuestion()
  const submit = (confirmAllergy: boolean) =>
    target &&
    move.mutate(
      { params: { id: order.id }, body: { lineIds: lines, ...target, confirmAllergy } },
      {
        onError: (e) => {
          if (!question.ask(e, () => submit(true))) action.onError(e)
        },
      },
    )
  const movable = order.lines.filter((l) => l.state !== 'removed' && l.state !== 'cancelled')
  const seats = [...new Set(movable.map((l) => l.seat).filter((s): s is number => s !== null))].sort(
    (a, b) => a - b,
  )
  const toggle = (ids: string[]) =>
    setLines(
      ids.every((id) => lines.includes(id))
        ? lines.filter((id) => !ids.includes(id))
        : [...new Set([...lines, ...ids])],
    )
  return (
    <div className="grid gap-4">
      <fieldset className="grid gap-2">
        <legend className="mb-2 font-semibold">{t('move.what')}</legend>
        <div className="flex flex-wrap gap-2">
          <Chip on={lines.length === movable.length} onClick={() => toggle(movable.map((l) => l.id))}>
            {t('move.all')}
          </Chip>
          {seats.map((seat) => {
            const ids = movable.filter((l) => l.seat === seat).map((l) => l.id)
            return (
              <Chip key={seat} on={ids.every((id) => lines.includes(id))} onClick={() => toggle(ids)}>
                {t('seat.number', { seat })}
              </Chip>
            )
          })}
        </div>
        {movable.map((line) => (
          <Chip key={line.id} on={lines.includes(line.id)} onClick={() => toggle([line.id])}>
            {qtyText(line)} {localName(line)}
          </Chip>
        ))}
      </fieldset>
      <fieldset className="flex flex-wrap gap-2">
        <legend className="mb-2 font-semibold">{t('move.where')}</legend>
        {tables
          .filter((table) => !order.tableIds.includes(table.id))
          .map((table) => (
            <Chip
              key={table.id}
              on={target?.toTableId === table.id}
              onClick={() => setTarget({ toTableId: table.id })}
            >
              {table.name}
            </Chip>
          ))}
        {orders
          .filter((o) => o.id !== order.id && o.tableIds.length === 0)
          .map((o) => (
            <Chip key={o.id} on={target?.toOrderId === o.id} onClick={() => setTarget({ toOrderId: o.id })}>
              #{o.number}
            </Chip>
          ))}
      </fieldset>
      <Button
        size="lg"
        disabled={!target || lines.length === 0}
        busy={move.isPending}
        onClick={() => submit(false)}
      >
        {t('move.do')}
      </Button>
      {question.dialog}
    </div>
  )
}

function WaiterForm({ order, onDone }: { order: Order; onDone: () => void }) {
  const localName = useLocalName()
  const action = useOrderAction(onDone)
  const hand = useAction(orderingApi.handOver, action)
  const staff = useApi(orderingApi.staff)
  return (
    <div className="flex flex-wrap gap-2">
      {(staff.data ?? []).map((person) => (
        <Chip
          key={person.id}
          on={order.waiterId === person.id}
          onClick={() =>
            hand.mutate(
              { params: { id: order.id }, body: { userId: person.id } },
              { onError: action.onError },
            )
          }
        >
          {localName(person)}
        </Chip>
      ))}
    </div>
  )
}

const DEPOSIT_METHODS = ['cash', 'card', 'bank_transfer'] as const

/** Money taken for this order before its bill, such as for a cake ordered ahead. */
function DepositForm({ order, onDone }: { order: Order; onDone: () => void }) {
  const t = useT('ordering')
  const payments = useT('payments')
  const toast = useToast()
  const errorText = useErrorText('payments')
  const take = useAction(orderingApi.takeOrderDeposit, { ...useOrderAction(onDone) })
  const [paymentId] = useState(newId)
  const [amount, setAmount] = useState<number | null>(null)
  const [method, setMethod] = useState<(typeof DEPOSIT_METHODS)[number]>('cash')
  return (
    <div className="grid gap-4">
      <MoneyField label={t('deposit.amount')} value={amount} onChange={setAmount} autoFocus />
      <SelectField
        label={payments('deposit.method')}
        value={method}
        onChange={(e) => setMethod(e.target.value as (typeof DEPOSIT_METHODS)[number])}
        options={DEPOSIT_METHODS.map((m) => ({ value: m, label: payments(`method.${m}`) }))}
      />
      <Button
        size="lg"
        disabled={!amount}
        busy={take.isPending}
        onClick={() =>
          take.mutate(
            { params: { id: order.id }, body: { paymentId, method, amountFils: amount ?? 0 } },
            { onError: (e) => toast('error', errorText(e)) },
          )
        }
      >
        {t('more.deposit')}
      </Button>
    </div>
  )
}

function CancelForm({ order, onDone }: { order: Order; onDone: () => void }) {
  const t = useT('ordering')
  const navigate = useNavigate()
  const action = useOrderAction(onDone)
  const cancel = useAction(orderingApi.cancelOrder, {
    ...action,
    onDone: () => navigate('/pos'),
  })
  const sent = order.lines.some((l) => l.state === 'sent')
  const [reason, setReason] = useState('')
  const [made, setMade] = useState<boolean | null>(sent ? null : false)
  return (
    <div className="grid gap-4">
      <ReasonField kind="cancel" value={reason} onChange={setReason} />
      {sent && <MadeField value={made} onChange={setMade} />}
      <Button
        size="lg"
        variant="danger"
        disabled={!reason.trim() || made === null}
        busy={cancel.isPending}
        onClick={() =>
          cancel.mutate(
            { params: { id: order.id }, body: { reason: reason.trim(), made: made === true } },
            { onError: action.onError },
          )
        }
      >
        {t('more.cancel')}
      </Button>
    </div>
  )
}
