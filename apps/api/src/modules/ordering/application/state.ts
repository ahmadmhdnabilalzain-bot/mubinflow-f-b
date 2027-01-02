import type { Allergen, InvoiceLine, InvoiceTotals, SaleLine } from '@mubinflow/contracts'
import type { FeeProfile } from '@mubinflow/core'
import type { Selectable } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import type { DB } from '../../../platform/db-types.ts'
import { conflict, notFound } from '../../../platform/errors.ts'
import { runsThisBranch } from '../../../platform/responsibility.ts'
import { taxDocument } from '../../tax/index.ts'
import { type DiscountRule, openShares, type Share } from '../domain/money.ts'
import { assertSameMode } from './practice.ts'

export type OrderRow = Selectable<DB['ordering.guestOrder']>
export type LineRow = Selectable<DB['ordering.orderLine']>
export type CheckRow = Selectable<DB['ordering.guestCheck']>
export type DiscountRow = Selectable<DB['ordering.discount']>

export interface StoredOption {
  optionId: string | null
  name: string
  nameAr: string | null
  qty: number
  priceFils: number
  removesTag?: string | null
  onSide?: boolean
}
export interface StoredPart {
  menuItemId: string
  stepId: string
  name: string
  nameAr: string | null
  prepArea: string
  prepMinutes: number | null
  surchargeFils: number
  options: StoredOption[]
}

export const optionsOf = (line: Pick<LineRow, 'options'>) => line.options as StoredOption[]
export const partsOf = (line: Pick<LineRow, 'parts'>) => line.parts as StoredPart[]

export interface CheckState {
  row: CheckRow
  shares: Share[]
  paidFils: number
  lines: InvoiceLine[]
  totals: InvoiceTotals
  openFils: number
}

export interface OrderState {
  order: OrderRow
  profile: FeeProfile
  tableIds: string[]
  lines: LineRow[]
  discounts: DiscountRow[]
  checks: CheckState[]
}

/** Lines that are on the bill. */
export const billable = (line: LineRow) => line.state === 'draft' || line.state === 'sent'

export const discountRules = (discounts: readonly DiscountRow[]): DiscountRule[] =>
  discounts.filter((d) => !d.removedAt).map((d) => ({ lineId: d.lineId, kind: d.kind, value: d.value }))

export const priced = (lines: readonly LineRow[]) =>
  lines
    .filter(billable)
    .map((l) => ({ id: l.id, qty: l.qty, grossFils: l.grossFils, noDiscounts: l.noDiscounts }))

/** The line as tax and the invoice want it, for the part of it that a check carries. */
export function saleLine(line: LineRow, share: Share): SaleLine {
  const parts = partsOf(line)
  return {
    lineId: line.id,
    menuItemId: line.menuItemId,
    name: line.name,
    nameAr: line.nameAr,
    type: line.itemType as SaleLine['type'],
    qty: share.qty,
    soldBy: line.soldBy as SaleLine['soldBy'],
    unitPriceFils: line.unitPriceFils,
    options: [
      ...optionsOf(line),
      ...parts.flatMap((p) => [
        { optionId: null, name: p.name, nameAr: p.nameAr, qty: 1, priceFils: p.surchargeFils },
        ...p.options,
      ]),
    ].map(({ optionId, name, nameAr, qty, priceFils }) => ({ optionId, name, nameAr, qty, priceFils })),
    grossFils: share.grossFils,
    discountFils: share.discountFils + share.orderDiscountFils,
    amountFils: share.amountFils,
    vatCategory: line.vatCategory as SaleLine['vatCategory'],
    chargeable: line.chargeable,
  }
}

/** Checks worth showing: those with something on them, or the only one there is. */
export function visibleChecksOf(state: OrderState): OrderState['checks'] {
  const full = state.checks.filter((c) => c.shares.length > 0 || c.paidFils > 0 || c.row.status === 'paid')
  return full.length > 0 ? full : state.checks.slice(0, 1)
}

/** Locks the order until the transaction ends, so two phones change one bill one after the other. */
export async function lockOrder(ctx: Ctx, orderId: string): Promise<OrderRow> {
  const order = await ctx.tx
    .selectFrom('ordering.guestOrder')
    .selectAll()
    .where('id', '=', orderId)
    .where('branchId', '=', ctx.branch)
    .forUpdate()
    .executeTakeFirst()
  if (!order) throw notFound('Order')
  return order
}

/** Only the server in charge of a branch writes its orders. Another one would never get its changes there. */
export async function assertInCharge(ctx: Ctx): Promise<void> {
  if (!(await runsThisBranch(ctx))) {
    throw conflict('branch_elsewhere', 'This branch takes its orders on its own server')
  }
}

/** An order that waits for its money stays in one piece: a part of it paid must not start all of it. */
export function assertNotAwaitingPayment(order: OrderRow): void {
  if (order.payBy && order.status === 'open') {
    throw conflict('waiting_for_payment', 'This order goes to the kitchen once it is paid')
  }
}

export async function lockOpenOrder(ctx: Ctx, orderId: string): Promise<OrderRow> {
  await assertInCharge(ctx)
  const order = await lockOrder(ctx, orderId)
  if (order.status !== 'open') throw conflict('order_closed', 'This order is already closed')
  await assertSameMode(ctx, order)
  return order
}

/** Everything about some orders, priced. One query per table however many orders. */
export async function loadStates(ctx: Ctx, orders: readonly OrderRow[]): Promise<OrderState[]> {
  if (orders.length === 0) return []
  const ids = orders.map((o) => o.id)
  const [tables, lines, discounts, checks] = [
    await ctx.tx.selectFrom('ordering.orderTable').selectAll().where('orderId', 'in', ids).execute(),
    await ctx.tx
      .selectFrom('ordering.orderLine')
      .selectAll()
      .where('orderId', 'in', ids)
      .orderBy('position')
      // A part cancelled off a line shares its position and follows it.
      .orderBy('cancelledAt', (o) => o.asc().nullsFirst())
      .execute(),
    await ctx.tx.selectFrom('ordering.discount').selectAll().where('orderId', 'in', ids).execute(),
    await ctx.tx
      .selectFrom('ordering.guestCheck')
      .selectAll()
      .where('orderId', 'in', ids)
      .where('status', '<>', 'void')
      .orderBy('number')
      .execute(),
  ]
  const checkIds = checks.map((c) => c.id)
  const items = checkIds.length
    ? await ctx.tx.selectFrom('ordering.checkItem').selectAll().where('checkId', 'in', checkIds).execute()
    : []
  const payments = checkIds.length
    ? await ctx.tx.selectFrom('ordering.checkPayment').selectAll().where('checkId', 'in', checkIds).execute()
    : []

  // Grouped once: looked through for every order, the work grew with the square of the orders that are open.
  const linesOf = Map.groupBy(lines, (l) => l.orderId)
  const discountsOf = Map.groupBy(discounts, (d) => d.orderId)
  const checksOf = Map.groupBy(checks, (c) => c.orderId)
  const tablesOf = Map.groupBy(tables, (t) => t.orderId)
  const itemsOf = Map.groupBy(items, (i) => i.checkId)
  const paymentsOf = Map.groupBy(payments, (p) => p.checkId)

  return orders.map((order) => {
    const profile = order.feeProfile as FeeProfile
    const own = linesOf.get(order.id) ?? []
    const byId = new Map(own.map((l) => [l.id, l]))
    const position = new Map(own.map((l, i) => [l.id, i]))
    const ownDiscounts = (discountsOf.get(order.id) ?? []).filter((d) => !d.removedAt)
    const ownChecks = checksOf.get(order.id) ?? []
    const fixed = (c: CheckRow) => !c.rest || c.status === 'paid'
    const stored = (c: CheckRow): Share[] => itemsOf.get(c.id) ?? []
    const taken = ownChecks.filter(fixed).flatMap(stored)
    const rest = openShares(priced(own), discountRules(ownDiscounts), taken)
    return {
      order,
      profile,
      tableIds: (tablesOf.get(order.id) ?? [])
        .filter((t) => !t.releasedAt || order.status !== 'open')
        .map((t) => t.tableId),
      lines: own,
      discounts: ownDiscounts,
      checks: ownChecks.map((row) => {
        const shares = (fixed(row) ? stored(row) : rest).toSorted(
          (a, b) => (position.get(a.lineId) ?? 0) - (position.get(b.lineId) ?? 0),
        )
        const sale = shares.flatMap((share) => {
          const line = byId.get(share.lineId)
          return line ? [saleLine(line, share)] : []
        })
        const { lines: taxed, totals } = taxDocument(sale, profile, row.roundingFils)
        const paidFils = (paymentsOf.get(row.id) ?? []).reduce((s, p) => s + p.amountFils, 0)
        return {
          row,
          shares,
          paidFils,
          lines: taxed,
          totals,
          openFils: row.status === 'paid' ? 0 : totals.totalFils - paidFils,
        }
      }),
    }
  })
}

export async function loadState(ctx: Ctx, order: OrderRow): Promise<OrderState> {
  const [state] = await loadStates(ctx, [order])
  if (!state) throw notFound('Order')
  return state
}

export function sumTotals(checks: readonly CheckState[]): InvoiceTotals {
  const total: InvoiceTotals = {
    netFils: 0,
    discountFils: 0,
    serviceChargeFils: 0,
    municipalityFeeFils: 0,
    vatFils: 0,
    roundingFils: 0,
    totalFils: 0,
  }
  for (const check of checks) {
    for (const key of Object.keys(total) as (keyof InvoiceTotals)[]) total[key] += check.totals[key]
  }
  return total
}

/** Every allergy known for the order: told to the waiter, or on the guest's profile. */
export const knownAllergies = (order: OrderRow, guest: readonly Allergen[]) => [
  ...new Set([...(order.allergies as Allergen[]), ...guest]),
]

/** Nobody may change what money has already been taken for. */
/** Money on a check fixes what is on it, except on one that was opened again to be corrected. */
const fixesItsLines = (c: CheckState) =>
  c.row.status === 'paid' || (c.paidFils > 0 && !c.row.reopenedInvoiceId)

export function assertUnpaid(state: OrderState, lineIds: readonly string[]): void {
  const locked = state.checks.filter(fixesItsLines).flatMap((c) => c.shares.map((s) => s.lineId))
  if (lineIds.some((id) => locked.includes(id))) {
    throw conflict('already_paid', 'Money was already taken for this')
  }
}

/** Any money at all: an order with it cannot be thrown away or merged. */
export const hasPayments = (state: OrderState) =>
  state.checks.some((c) => c.paidFils > 0 || c.row.status === 'paid' || c.row.reopenedInvoiceId !== null)

/** Money that keeps the order's discounts and charges as they are. */
export const hasFixedPayments = (state: OrderState) => state.checks.some(fixesItsLines)

/** The parts of a split that nobody has paid anything of. */
export const unpaidParts = (state: OrderState) =>
  state.checks.filter(
    (c) => !c.row.rest && c.row.status === 'open' && c.paidFils === 0 && !c.row.reopenedInvoiceId,
  )

/** Splits that nobody has paid are undone when prices change, because their amounts would be wrong. */
export async function resetSplit(ctx: Ctx, state: OrderState): Promise<void> {
  const stale = unpaidParts(state)
  if (stale.length === 0) return
  await ctx.tx
    .updateTable('ordering.guestCheck')
    .set({ status: 'void' })
    .where(
      'id',
      'in',
      stale.map((c) => c.row.id),
    )
    .execute()
  await ctx.audit('ordering.split_reset', { entity: 'order', entityId: state.order.id })
}

export async function nextCheckNumber(ctx: Ctx, orderId: string): Promise<number> {
  const { max } = await ctx.tx
    .selectFrom('ordering.guestCheck')
    .select((eb) => eb.fn.max('number').as('max'))
    .where('orderId', '=', orderId)
    .executeTakeFirstOrThrow()
  return (max ?? 0) + 1
}

/** The check that collects everything not split off. One exists while there is something to collect. */
export async function ensureRestCheck(ctx: Ctx, orderId: string): Promise<void> {
  const existing = await ctx.tx
    .selectFrom('ordering.guestCheck')
    .select('id')
    .where('orderId', '=', orderId)
    .where('rest', '=', true)
    .where('status', '=', 'open')
    .executeTakeFirst()
  if (existing) return
  await ctx.tx
    .insertInto('ordering.guestCheck')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      orderId,
      number: await nextCheckNumber(ctx, orderId),
      rest: true,
      status: 'open',
    })
    .execute()
}
