import {
  type Bill,
  type Buyer,
  type Check,
  type InvoiceDocument,
  type InvoiceTotals,
  PaymentMethod,
  type SalePayment,
  type SplitInput,
} from '@mubinflow/contracts'
import { allocate } from '@mubinflow/core'
import { needsBuyerAddress } from '@mubinflow/uae-rules'
import { consumerNotice } from '../../../platform/consumer.ts'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { entityAt, getBranch, getCompany } from '../../identity/index.ts'
import { assertDepositAnswered } from '../../payments/index.ts'
import { getInvoice, issueInvoice } from '../../tax/index.ts'
import { type Share, splitByAmounts, splitByLines, splitBySeat, splitEvenly } from '../domain/money.ts'
import { tellFloor } from './guest-news.ts'
import { sendLines } from './kitchen.ts'
import { billLines } from './lines-of-check.ts'
import { assertMaySettle } from './money-rules.ts'
import { release } from './orders.ts'
import { announce, assertSameMode } from './practice.ts'
import { about, tableIdsOf, tableNames, touched } from './shared.ts'
import {
  assertInCharge,
  assertNotAwaitingPayment,
  type CheckState,
  ensureRestCheck,
  loadState,
  lockOpenOrder,
  lockOrder,
  nextCheckNumber,
  type OrderRow,
  type OrderState,
  resetSplit,
  saleLine,
  sumTotals,
} from './state.ts'

async function storeItems(ctx: Ctx, checkId: string, shares: readonly Share[]): Promise<void> {
  if (shares.length === 0) return
  await ctx.tx
    .insertInto('ordering.checkItem')
    .values(
      shares.map((s) => ({
        id: ctx.newId(),
        companyId: ctx.companyId,
        branchId: ctx.branch,
        checkId,
        ...s,
      })),
    )
    .execute()
}

/**
 * Divides what nobody has started paying into checks. An earlier split that was not paid is undone first, so
 * splitting again always starts from the whole open bill.
 */
type SplitGuard = (ctx: Ctx, checkIds: string[]) => Promise<void>
const splitGuards = new Map<string, SplitGuard>()

/** Lets the module that takes money refuse to rearrange bills while money is on its way to one of them. */
export function guardSplit(name: string, guard: SplitGuard): void {
  splitGuards.set(name, guard)
}

export async function split(ctx: Ctx, orderId: string, input: SplitInput): Promise<void> {
  const order = await lockOpenOrder(ctx, orderId)
  assertNotAwaitingPayment(order)
  const before = await loadState(ctx, order)
  for (const guard of splitGuards.values()) {
    await guard(
      ctx,
      before.checks.filter((check) => check.row.status === 'open').map((check) => check.row.id),
    )
  }
  await resetSplit(ctx, before)
  if (input.by === 'none') return touched(ctx, orderId)
  await ensureRestCheck(ctx, orderId)
  const state = await loadState(ctx, order)
  const rest = state.checks.find((c) => c.row.rest && c.row.status === 'open')
  if (!rest || rest.shares.length === 0) throw conflict('nothing_to_split', 'There is nothing left to split')
  if (rest.paidFils > 0 || rest.row.reopenedInvoiceId) {
    throw conflict('already_paid', 'A part of this check was already paid')
  }

  let checks: Share[][]
  if (input.by === 'even') checks = splitEvenly(rest.shares, input.ways)
  else if (input.by === 'seat') {
    checks = splitBySeat(rest.shares, new Map(state.lines.map((l) => [l.id, l.seat])))
    if (checks.length === 0) throw conflict('no_seats', 'No item has a seat number')
  } else if (input.by === 'items') checks = splitByLines(rest.shares, input.checks)
  else if (input.by === 'percent') {
    // Hundredths of a percent, so that 12.5 and its like add up exactly.
    const shares = input.percents.map((p) => Math.round(p * 100))
    if (shares.reduce((s, x) => s + x, 0) !== 10_000) {
      throw invalid('percents_differ', 'The percentages must add up to 100')
    }
    const amount = rest.shares.reduce((s, x) => s + x.amountFils, 0)
    checks = splitByAmounts(rest.shares, allocate(amount, shares))
  } else {
    const total = input.amounts.reduce((s, a) => s + a, 0)
    if (total !== rest.totals.totalFils) {
      throw invalid(
        'amounts_differ',
        `The amounts add up to ${total}, the bill is ${rest.totals.totalFils}`,
        {
          totalFils: rest.totals.totalFils,
        },
      )
    }
    // Lines are priced before charges added on top, so the wanted totals are scaled to them.
    const amount = rest.shares.reduce((s, x) => s + x.amountFils, 0)
    checks = splitByAmounts(rest.shares, allocate(amount, input.amounts))
  }

  let number = await nextCheckNumber(ctx, orderId)
  for (const shares of checks.filter((c) => c.length > 0)) {
    const id = ctx.newId()
    await ctx.tx
      .insertInto('ordering.guestCheck')
      .values({
        id,
        companyId: ctx.companyId,
        branchId: ctx.branch,
        orderId,
        number: number++,
        rest: false,
        status: 'open',
      })
      .execute()
    await storeItems(ctx, id, shares)
  }
  await ctx.audit('ordering.split', {
    entity: 'order',
    entityId: orderId,
    details: { number: order.number, by: input.by, checks: checks.length },
  })
  await touched(ctx, orderId)
}

/** What payments needs to know about a check to take money for it. Reads only. */
export interface CheckForPayment {
  /** Money must not be taken until the buyer's address is added. */
  checkId: string
  orderId: string
  orderNumber: number
  checkNumber: number
  status: 'open' | 'paid'
  /** The check that holds everything nobody split off. */
  rest: boolean
  /** Opened again after it was closed: what was paid is still on it. */
  reopened: boolean
  totalFils: number
  /** What the total is made of. */
  totals: InvoiceTotals
  openFils: number
  guestId: string | null
  /** A practice bill: no money is booked for it. */
  practice: boolean
  waiterId: string | null
  waiterName: string | null
  reservationId: string | null
  channel: string
  tableNames: string[]
  invoiceId: string | null
  invoiceNumber: string | null
  lines: (Check['lines'][number] & { menuItemId: string | null })[]
  buyer: Buyer | null
  /** The invoice could not be made as things stand, so no money may be taken yet. */
  buyerAddressMissing: boolean
}

/** One check of this branch, or nothing when it does not exist or was split again. */
export async function checkForPayment(ctx: Ctx, checkId: string): Promise<CheckForPayment | null> {
  const found = await ctx.tx
    .selectFrom('ordering.guestCheck as c')
    .innerJoin('ordering.guestOrder as o', 'o.id', 'c.orderId')
    .selectAll('o')
    .where('c.id', '=', checkId)
    .where('c.branchId', '=', ctx.branch)
    .executeTakeFirst()
  if (!found) return null
  const state = await loadState(ctx, found)
  const check = state.checks.find((c) => c.row.id === checkId)
  if (!check) return null
  const names = await tableNames(ctx)
  const buyer = check.row.buyer as Buyer | null
  return {
    checkId,
    buyer,
    buyerAddressMissing: !found.practice && needsBuyerAddress(buyer, check.totals.totalFils),
    orderId: found.id,
    orderNumber: found.number,
    checkNumber: check.row.number,
    status: check.row.status === 'paid' ? 'paid' : 'open',
    rest: check.row.rest,
    reopened: check.row.status === 'open' && check.row.reopenedInvoiceId !== null,
    totalFils: check.totals.totalFils,
    totals: check.totals,
    openFils: found.status === 'cancelled' ? 0 : check.openFils,
    guestId: found.guestId,
    practice: found.practice,
    waiterId: found.waiterId,
    waiterName: found.waiterName,
    reservationId: found.reservationId,
    channel: found.channel,
    tableNames: names(state.tableIds),
    invoiceId: check.row.invoiceId,
    invoiceNumber: check.row.invoiceNumber,
    lines: billLines(state, check).map((l, i) => ({ ...l, menuItemId: check.lines[i]?.menuItemId ?? null })),
  }
}

/** Which of these orders, or bookings with an order, have been settled. */
export async function closedBills(ctx: Ctx, ids: readonly string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set()
  const rows = await ctx.tx
    .selectFrom('ordering.guestOrder')
    .select(['id', 'reservationId'])
    .where('branchId', '=', ctx.branch)
    .where('status', '=', 'closed')
    .where((eb) => eb.or([eb('id', 'in', [...ids]), eb('reservationId', 'in', [...ids])]))
    .execute()
  return new Set(rows.flatMap((r) => (r.reservationId ? [r.id, r.reservationId] : [r.id])))
}

/** Finds a check and locks its order, so its amounts cannot move while we look at them. */
export async function lockCheck(ctx: Ctx, checkId: string, use: 'read' | 'write' = 'write') {
  if (use === 'write') await assertInCharge(ctx)
  const found = await ctx.tx
    .selectFrom('ordering.guestCheck')
    .select('orderId')
    .where('id', '=', checkId)
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()
  if (!found) throw notFound('Check')
  const order = await lockOrder(ctx, found.orderId)
  if (use === 'write') await assertSameMode(ctx, order)
  const state = await loadState(ctx, order)
  const check = state.checks.find((c) => c.row.id === checkId)
  if (!check) throw conflict('check_changed', 'The bill was split again. Look at it once more')
  return { order, state, check }
}

const openCheck = (check: CheckState) => {
  if (check.row.status === 'paid') throw conflict('check_paid', 'This check is already paid')
}

export async function setBuyer(ctx: Ctx, checkId: string, buyer: Buyer | null): Promise<string> {
  const { order, check } = await lockCheck(ctx, checkId)
  openCheck(check)
  if (needsBuyerAddress(buyer, check.totals.totalFils)) {
    throw invalid('buyer_address_needed', 'An invoice over AED 10,000 needs the buyer address')
  }
  await ctx.tx
    .updateTable('ordering.guestCheck')
    .set({ buyer: buyer ? json(buyer) : null })
    .where('id', '=', checkId)
    .execute()
  await ctx.audit('ordering.buyer_set', {
    entity: 'order',
    entityId: order.id,
    details: { number: order.number, name: buyer?.name ?? null },
  })
  await touched(ctx, order.id)
  return order.id
}

/** Records that a bill was asked for. Printing it again marks it as a copy. */
export async function printBill(ctx: Ctx, checkId: string): Promise<void> {
  const { order, check } = await lockCheck(ctx, checkId)
  if (check.shares.length === 0) throw conflict('empty_check', 'There is nothing on this check yet')
  const now = ctx.now.toISOString()
  await ctx.tx
    .updateTable('ordering.guestCheck')
    .set({
      billPrints: check.row.billPrints + 1,
      billPrintedAt: now,
      replacedBill: order.changedAfterBill || check.row.replacedBill,
    })
    .where('id', '=', checkId)
    .execute()
  await ctx.tx
    .updateTable('ordering.guestOrder')
    .set({
      billAskedAt: order.billAskedAt ?? (order.status === 'open' ? now : null),
      billPrintedAt: now,
      changedAfterBill: false,
    })
    .where('id', '=', order.id)
    .execute()
  await announce(ctx, order, 'ordering.bill_printed', {
    ...about(order, await tableIdsOf(ctx, order.id)),
    checkId,
    copy: check.row.billPrints + 1,
    totalFils: check.totals.totalFils,
    byName: ctx.actor.name,
  })
  await ctx.audit('ordering.bill_printed', {
    entity: 'order',
    entityId: order.id,
    details: {
      number: order.number,
      check: check.row.number,
      copy: check.row.billPrints > 0,
      totalFils: check.totals.totalFils,
    },
  })
  await touched(ctx, order.id)
}

export async function bill(ctx: Ctx, checkId: string): Promise<Bill> {
  const { order, state, check } = await lockCheck(ctx, checkId, 'read')
  if (!check.row.billPrintedAt) throw conflict('bill_not_asked', 'Ask for the bill first')
  const [branch, company] = [await getBranch(ctx, ctx.branch), await getCompany(ctx)]
  const entity = await entityAt(ctx, branch.id)
  const names = await tableNames(ctx)
  return {
    checkId,
    orderNumber: order.number,
    tableNames: names(state.tableIds),
    covers: order.covers,
    waiterName: order.waiterName,
    printedAt: check.row.billPrintedAt,
    copy: check.row.billPrints > 1,
    replaces: check.row.replacedBill,
    practice: order.practice,
    seller: {
      name: company.name,
      legalName: entity.name,
      legalNameAr: entity.nameAr,
      // A practice bill must not pass for a tax document.
      trn: order.practice ? null : entity.trn,
      branchName: branch.name,
      branchNameAr: branch.nameAr,
      address: branch.address,
      addressAr: branch.addressAr,
      phone: branch.phone,
    },
    buyer: check.row.buyer as Buyer | null,
    lines: check.lines,
    totals: check.totals,
    paidFils: check.paidFils,
    minimumChargeFils: (await consumerNotice(ctx)).minimumChargeFils,
    // Filled in by the route, which knows whether the venue takes payments online.
    payUrl: null,
  }
}

/** Closes the order when every check is settled, and frees its tables. */
async function settle(ctx: Ctx, order: OrderRow, state: OrderState): Promise<boolean> {
  if (order.status !== 'open') return false
  const waiting =
    state.lines.some((l) => l.state === 'pending') ||
    state.checks.some((c) => c.row.status === 'open' && c.shares.length > 0)
  if (waiting || !state.checks.some((c) => c.row.status === 'paid')) return false
  const tables = await tableIdsOf(ctx, order.id)
  await ctx.tx
    .updateTable('ordering.guestOrder')
    .set({
      status: 'closed',
      closedAt: ctx.now.toISOString(),
      // The bill settles whatever a guest ordered, unless the paying is what sent it to the kitchen.
      ...(order.payBy ? {} : { guestSeenAt: ctx.now.toISOString() }),
    })
    .where('id', '=', order.id)
    .execute()
  await release(ctx, order.id)
  await announce(ctx, order, 'ordering.order_closed', {
    ...about(order, tables),
    totalFils: sumTotals(state.checks.filter((c) => c.row.status === 'paid')).totalFils,
    openedAt: order.openedAt,
    covers: order.covers,
  })
  await ctx.audit('ordering.closed', {
    entity: 'order',
    entityId: order.id,
    details: { number: order.number },
  })
  return true
}

/** The payments of a check, less what was given back out of them when it was corrected. */
async function paymentsOf(ctx: Ctx, checkId: string) {
  const rows = await ctx.tx
    .selectFrom('ordering.checkPayment')
    .selectAll()
    .where('checkId', '=', checkId)
    .orderBy('id')
    .execute()
  const returned = (paymentId: string) =>
    rows.filter((r) => r.returnsPaymentId === paymentId).reduce((s, r) => s + r.amountFils, 0)
  return rows
    .filter((r) => !r.returnsPaymentId)
    .map((r) => ({
      ...r,
      amountFils: r.amountFils + returned(r.paymentId),
      returnedFils: -returned(r.paymentId),
    }))
    .filter((r) => r.amountFils > 0 || r.tipFils > 0)
}

/**
 * Fixes what is on the check, issues its tax invoice and marks it paid. The order must be locked. roundingFils comes
 * on top of what the check already carries from before it was opened again.
 */
export async function closeCheck(
  ctx: Ctx,
  order: OrderRow,
  state: OrderState,
  check: CheckState,
  extra: { roundingFils: number; buyer?: Buyer | null | undefined },
): Promise<{ invoice: InvoiceDocument | null; orderClosed: boolean }> {
  const lineIds = check.shares.map((s) => s.lineId)
  // Paid before it was sent, as at a counter: the kitchen gets it now.
  const drafts = state.lines.filter((l) => l.state === 'draft' && lineIds.includes(l.id))
  // Once nothing is left to pay, an order that waited for its money is like any other. Until then nothing is made.
  const owing = state.checks.some(
    (c) => c.row.id !== check.row.id && c.row.status === 'open' && c.shares.length > 0,
  )
  if (order.payBy && !owing) {
    await ctx.tx.updateTable('ordering.guestOrder').set({ payBy: null }).where('id', '=', order.id).execute()
  }
  if (!order.payBy || !owing) await sendLines(ctx, order, drafts, { paid: true })
  // A guest who paid first hands nothing to anybody: without a ring only the kitchen would know.
  if (order.payBy && !owing && drafts.length > 0) await tellFloor(ctx, order.id)
  if (check.row.rest) await storeItems(ctx, check.row.id, check.shares)
  if (order.practice) return closePractice(ctx, order, check, extra.roundingFils)

  const payments = await paymentsOf(ctx, check.row.id)
  const replaced = check.row.reopenedInvoiceId
    ? (await getInvoice(ctx, check.row.reopenedInvoiceId)).invoice
    : null
  const before = new Set(replaced?.payments.map((p) => p.paymentId))
  const roundingFils = check.row.roundingFils + extra.roundingFils
  const tables = await tableNames(ctx)
  const byId = new Map(state.lines.map((l) => [l.id, l]))
  const invoice = await issueInvoice(
    ctx,
    {
      checkId: check.row.id,
      orderId: order.id,
      orderNumber: String(order.number),
      channel: order.channel as InvoiceDocument['channel'],
      guestId: order.guestId,
      staffId: order.waiterId,
      // A re-opened order has let its tables go: the new invoice names the ones of the old.
      tableName: tables(await tableIdsOf(ctx, order.id)).join(', ') || (replaced?.tableName ?? null),
      covers: order.covers,
      buyer: extra.buyer === undefined ? (check.row.buyer as Buyer | null) : extra.buyer,
      feeProfile: state.profile,
      lines: check.shares.flatMap((share) => {
        const line = byId.get(share.lineId)
        return line ? [saleLine(line, share)] : []
      }),
      payments: payments.map((p) => ({
        paymentId: p.paymentId,
        method: PaymentMethod.parse(p.method),
        amountFils: p.amountFils,
        tipFils: p.tipFils,
        // Taken after the bill was opened again, so that reports count it and nothing twice.
        ...(replaced && !before.has(p.paymentId) ? { fresh: true } : {}),
        ...(p.returnedFils ? { returnedFils: p.returnedFils } : {}),
      })),
      roundingFils,
    },
    replaced?.id,
  )
  await ctx.tx
    .updateTable('ordering.guestCheck')
    .set({
      status: 'paid',
      roundingFils,
      reopenedInvoiceId: null,
      totalFils: invoice.totals.totalFils,
      invoiceId: invoice.id,
      invoiceNumber: invoice.number,
      closedAt: ctx.now.toISOString(),
    })
    .where('id', '=', check.row.id)
    .execute()
  const tableIds = await tableIdsOf(ctx, order.id)
  await announce(ctx, order, 'ordering.check_closed', {
    ...about(order, tableIds),
    checkId: check.row.id,
    invoiceId: invoice.id,
    totalFils: invoice.totals.totalFils,
  })
  const after = await loadState(ctx, order)
  return { invoice, orderClosed: await settle(ctx, order, after) }
}

/** A practice bill is paid off with no tax invoice: nothing was sold. */
async function closePractice(ctx: Ctx, order: OrderRow, check: CheckState, roundingFils: number) {
  await ctx.tx
    .updateTable('ordering.guestCheck')
    .set({
      status: 'paid',
      roundingFils,
      totalFils: check.totals.totalFils + roundingFils - check.totals.roundingFils,
      closedAt: ctx.now.toISOString(),
    })
    .where('id', '=', check.row.id)
    .execute()
  return { invoice: null, orderClosed: await settle(ctx, order, await loadState(ctx, order)) }
}

export interface PaymentResult {
  /** What is still to pay on this check. */
  openFils: number
  /** Set by the payment that finishes the check. */
  invoice: InvoiceDocument | null
  /** The check's tax invoice once it is paid in full, also when the same payment is sent again. */
  invoiceId: string | null
  orderClosed: boolean
}

export interface PaymentOptions {
  /** Cash rounding, only for the payment that finishes the check. */
  roundingFils?: number
  buyer?: Buyer | null
}

/**
 * Takes money already received off a check. For the payments package, which records the money itself.
 *
 * Locks the order, refuses more than is open, and when the check is fully paid issues the tax invoice in the
 * same transaction. The same paymentId twice counts once. The second answer carries the invoice's id but not the
 * document: a till that lost the first answer prints from that.
 */
export async function applyPayment(
  ctx: Ctx,
  checkId: string,
  payment: SalePayment,
  options: PaymentOptions = {},
): Promise<PaymentResult> {
  const { order, state, check } = await lockCheck(ctx, checkId)
  const before = await ctx.tx
    .selectFrom('ordering.checkPayment')
    .select(['checkId', 'amountFils'])
    .where('paymentId', '=', payment.paymentId)
    .executeTakeFirst()
  if (before) {
    if (before.checkId !== checkId || before.amountFils !== payment.amountFils) {
      throw conflict('payment_reused', 'This payment was already used')
    }
    return {
      openFils: check.openFils,
      invoice: null,
      invoiceId: check.row.invoiceId,
      orderClosed: order.status === 'closed',
    }
  }
  openCheck(check)
  if (order.status === 'cancelled') throw conflict('order_closed', 'This order was cancelled')
  const rounding = options.roundingFils ?? 0
  if (!Number.isInteger(rounding) || Math.abs(rounding) >= 100) {
    throw invalid('bad_rounding', 'Rounding is less than one dirham')
  }
  if (check.shares.length === 0) throw conflict('empty_check', 'There is nothing on this check yet')
  const open = check.openFils + rounding
  if (!Number.isInteger(payment.amountFils) || payment.amountFils <= 0) {
    throw invalid('bad_amount', 'The amount must be more than nothing')
  }
  if (payment.amountFils > open) {
    throw conflict('overpayment', `Only ${open} fils are open on this check`, { openFils: open })
  }
  await ctx.tx
    .insertInto('ordering.checkPayment')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      checkId,
      paymentId: payment.paymentId,
      method: payment.method,
      amountFils: payment.amountFils,
      tipFils: payment.tipFils,
      paidAt: ctx.now.toISOString(),
    })
    .execute()
  await ctx.audit('ordering.paid', {
    entity: 'order',
    entityId: order.id,
    details: {
      number: order.number,
      check: check.row.number,
      method: payment.method,
      amountFils: payment.amountFils,
    },
  })
  if (payment.amountFils < open) {
    if (options.buyer !== undefined) await setBuyer(ctx, checkId, options.buyer)
    await touched(ctx, order.id, true)
    return {
      openFils: check.openFils - payment.amountFils,
      invoice: null,
      invoiceId: null,
      orderClosed: false,
    }
  }
  const closed = await closeCheck(ctx, order, state, check, {
    roundingFils: rounding,
    buyer: options.buyer,
  })
  await touched(ctx, order.id, true)
  return { openFils: 0, invoiceId: closed.invoice?.id ?? null, ...closed }
}

/** A check with nothing to pay, such as a meal given free, still gets its invoice. */
export async function closeFree(ctx: Ctx, checkId: string): Promise<string> {
  const { order, state, check } = await lockCheck(ctx, checkId)
  openCheck(check)
  if (check.shares.length === 0) throw conflict('empty_check', 'There is nothing on this check yet')
  if (check.totals.totalFils !== 0) throw conflict('not_free', 'There is something to pay on this check')
  await assertMaySettle(ctx, order.id)
  const { orderClosed } = await closeCheck(ctx, order, state, check, { roundingFils: 0 })
  if (orderClosed) await assertDepositAnswered(ctx, order.id)
  await touched(ctx, order.id)
  return order.id
}
