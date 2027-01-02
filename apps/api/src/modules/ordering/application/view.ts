import type { Allergen, Check, KitchenState, Order, OrderLine } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { notFound } from '../../../platform/errors.ts'
import { billsInDoubt, depositLeftFor, depositUnansweredFils, moneyWaiting } from '../../payments/index.ts'
import { lineState } from '../domain/kitchen.ts'
import { lineDiscount } from '../domain/money.ts'
import { billLines } from './lines-of-check.ts'
import { areaOf, guestOf, tableNames, unseenNews } from './shared.ts'
import {
  billable,
  discountRules,
  knownAllergies,
  loadState,
  type OrderState,
  optionsOf,
  partsOf,
  sumTotals,
  visibleChecksOf,
} from './state.ts'
import { unsentOf } from './unsent.ts'

/** What the kitchen has done with each line of an order. */
async function kitchenStates(ctx: Ctx, orderId: string): Promise<Map<string, KitchenState | null>> {
  const rows = await ctx.tx
    .selectFrom('ordering.ticketLine as l')
    .innerJoin('ordering.ticket as t', 't.id', 'l.ticketId')
    .select(['l.lineId', 'l.readyAt', 't.state'])
    .where('t.orderId', '=', orderId)
    .where('l.cancelledAt', 'is', null)
    .execute()
  const states = new Map<string, KitchenState[]>()
  for (const row of rows) {
    const state = row.state === 'preparing' && row.readyAt ? 'ready' : row.state
    states.set(row.lineId, [...(states.get(row.lineId) ?? []), state])
  }
  return new Map([...states].map(([id, list]) => [id, lineState(list)]))
}

function checkView(
  state: OrderState,
  check: OrderState['checks'][number],
  unsure: Check['unsure'],
  waiting: Check['waiting'],
): Check {
  return {
    id: check.row.id,
    number: check.row.number,
    status: check.row.status === 'paid' ? 'paid' : 'open',
    rest: check.row.rest,
    reopened: check.row.status === 'open' && check.row.reopenedInvoiceId !== null,
    lines: billLines(state, check),
    totals: check.totals,
    paidFils: check.paidFils,
    openFils: check.openFils,
    buyer: check.row.buyer as Check['buyer'],
    billPrints: check.row.billPrints,
    invoiceId: check.row.invoiceId,
    invoiceNumber: check.row.invoiceNumber,
    unsure,
    waiting,
  }
}

export async function orderView(ctx: Ctx, orderId: string): Promise<Order> {
  const row = await ctx.tx
    .selectFrom('ordering.guestOrder')
    .selectAll()
    .where('id', '=', orderId)
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()
  if (!row) throw notFound('Order')
  const state = await loadState(ctx, row)
  const guest = await guestOf(ctx, row)
  const names = await tableNames(ctx)
  const depositFils = await depositLeftFor(ctx, orderId)
  const kitchen = await kitchenStates(ctx, orderId)
  const allergies = knownAllergies(row, guest?.allergies.map((a) => a.allergen) ?? [])
  const rules = discountRules(state.discounts)
  const checks = visibleChecksOf(state)
  const totals = sumTotals(checks)
  const unsure = await billsInDoubt(ctx)
  const held = await moneyWaiting(ctx)

  const amountOf = new Map<string, { discount: number; amount: number }>()
  for (const share of state.checks.flatMap((c) => c.shares)) {
    const now = amountOf.get(share.lineId) ?? { discount: 0, amount: 0 }
    amountOf.set(share.lineId, {
      discount: now.discount + share.discountFils + share.orderDiscountFils,
      amount: now.amount + share.amountFils,
    })
  }

  const lines: OrderLine[] = state.lines
    .filter((l) => l.state !== 'removed')
    .map((l) => {
      const money = billable(l)
        ? (amountOf.get(l.id) ?? { discount: 0, amount: 0 })
        : {
            discount: lineDiscount(
              l.grossFils,
              rules.find((r) => r.lineId === l.id),
            ),
            amount: l.state === 'pending' ? l.grossFils : 0,
          }
      return {
        id: l.id,
        key: l.clientKey,
        menuItemId: l.menuItemId,
        name: l.name,
        nameAr: l.nameAr,
        type: l.itemType as OrderLine['type'],
        soldBy: l.soldBy as OrderLine['soldBy'],
        qty: l.qty,
        unitPriceFils: l.unitPriceFils,
        options: optionsOf(l),
        parts: partsOf(l),
        seat: l.seat,
        course: l.course,
        note: l.note,
        leaveOut: l.leaveOut,
        state: l.state,
        kitchen: l.state === 'sent' ? (kitchen.get(l.id) ?? null) : null,
        grossFils: l.grossFils,
        discountFils: money.discount,
        amountFils: money.amount,
        allergens: l.allergens as Allergen[],
        allergyConflicts: (l.allergens as Allergen[]).filter((a) => allergies.includes(a)),
        allergyConfirmedBy: l.allergyConfirmedBy,
        minAge: l.minAge,
        addedBy: l.addedBy,
        sentAt: l.sentAt,
        cancel: l.cancelledAt
          ? { at: l.cancelledAt, by: l.cancelledBy ?? '', reason: l.cancelReason ?? '', made: l.made }
          : null,
      }
    })

  return {
    id: row.id,
    number: row.number,
    businessDay: row.businessDay,
    channel: row.channel as Order['channel'],
    practice: row.practice,
    status: row.status,
    tableIds: state.tableIds,
    tableNames: names(state.tableIds),
    areaId: (await areaOf(ctx, state.tableIds)) ?? null,
    covers: row.covers,
    handover: row.handover as Order['handover'],
    car: row.car,
    carHereAt: row.carHereAt,
    customerName: row.customerName,
    phone: row.phone,
    address: row.address,
    dueAt: row.dueAt,
    note: row.note,
    allergies: row.allergies as Allergen[],
    // Whoever is about to serve must know. The reason stays with the profile.
    guest,
    waiterId: row.waiterId,
    waiterName: row.waiterName,
    openedAt: row.openedAt,
    closedAt: row.closedAt,
    billAskedAt: row.billAskedAt,
    payBy: row.status === 'open' ? row.payBy : null,
    unsent: row.status === 'open' ? ((await unsentOf(ctx, [orderId])).get(orderId) ?? []) : [],
    changedAfterBill: row.changedAfterBill,
    idCheckedAge: row.idCheckedAge,
    depositFils,
    depositUnansweredFils: depositFils > 0 ? await depositUnansweredFils(ctx, orderId) : 0,
    leaveBy: row.leaveBy,
    guestNewsAt: unseenNews(row),
    lines,
    discounts: state.discounts.map((d) => ({
      id: d.id,
      lineId: d.lineId,
      kind: d.kind,
      value: d.value,
      reason: d.reason,
      givenBy: d.givenBy,
      approvedBy: d.approvedByName,
    })),
    checks: checks.map((c) =>
      checkView(
        state,
        c,
        unsure.get(c.row.id) ?? [],
        // What is in doubt is told as that.
        unsure.has(c.row.id) ? [] : (held.get(c.row.id) ?? []),
      ),
    ),
    totals,
    paymentUnsure: checks.some((c) => unsure.has(c.row.id)),
    paidFils: checks.reduce((s, c) => s + c.paidFils, 0),
    openFils: checks.reduce((s, c) => s + c.openFils, 0),
  }
}
