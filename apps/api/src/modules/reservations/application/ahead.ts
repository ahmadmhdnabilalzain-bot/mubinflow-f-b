import type { BodyOf, OrderAhead, reservationsApi } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { AppError, conflict, invalid } from '../../../platform/errors.ts'
import { runsThisBranch } from '../../../platform/responsibility.ts'
import { mayServe } from '../../compliance/index.ts'
import { getFloorPlan, listTables } from '../../floor/index.ts'
import {
  type AheadAllows,
  ageOfChoice,
  aheadIdSeen,
  aheadMenu,
  aheadOrder,
  aheadTiming,
  aheadWaitsForId,
  dropAheadLines,
  iftarAt,
  moveAheadOrder,
  payAheadOrder,
  placeAheadOrder,
  restoreAheadOrder,
  withdrawAheadOrder,
} from '../../ordering/index.ts'
import { creditInvoice, takesOnline } from '../../payments/index.ts'
import { getInvoice } from '../../tax/index.ts'
import { type Row, toEvent } from '../infrastructure/mapping.ts'
import { getRow, lockBook } from './booking.ts'
import { today } from './floor.ts'
import { ageNeeded } from './plan.ts'
import { loadRules } from './rules.ts'
import { keepMinimum } from './terms.ts'

const MINUTE = 60_000
/** How long after the booked time food may still be asked for. */
const AFTER_MINUTES = 60

interface Rule {
  startsAt?: string
  freeHours: number | null
  acceptedAt: string
}
const ruleOf = (row: Row) => (row.aheadRule as Rule | null) ?? null

export async function canOrderAhead(ctx: Ctx, row: Row): Promise<boolean> {
  return (
    row.status === 'booked' &&
    // Nothing is ordered for a table that is not confirmed.
    row.confirmBy === null &&
    // The table itself is paid for first.
    row.payBy === null &&
    Date.parse(row.startsAt) - (await aheadTiming(ctx)).noticeMinutes * MINUTE > ctx.now.getTime() &&
    (await loadRules(ctx)).orderAhead &&
    (await takesOnline(ctx))
  )
}

/** The first and last moment the food can be asked for: never sooner than the kitchen needs today. */
async function window(ctx: Ctx, row: Row) {
  const { noticeMinutes } = await aheadTiming(ctx)
  const earliest = Math.max(Date.parse(row.startsAt), ctx.now.getTime() + noticeMinutes * MINUTE)
  return { earliest, latest: earliest + AFTER_MINUTES * MINUTE }
}

/**
 * Maghrib for a booking that spans it: the guest sits from up to two hours before until half an hour after, and the
 * kitchen still has its usual notice.
 */
async function maghribFor(ctx: Ctx, row: Row): Promise<string | null> {
  const starts = Date.parse(row.startsAt)
  const maghrib = await iftarAt(ctx, new Date(starts))
  if (!maghrib) return null
  const at = maghrib.getTime()
  const { noticeMinutes } = await aheadTiming(ctx)
  if (starts < at - 120 * MINUTE || starts > at + 30 * MINUTE) return null
  return at - noticeMinutes * MINUTE >= ctx.now.getTime() ? maghrib.toISOString() : null
}

/** The time asked for: Maghrib itself, or a moment inside the range shown. */
async function wanted(ctx: Ctx, row: Row, input: { readyAt: string; atMaghrib?: boolean | undefined }) {
  if (!input.atMaghrib) return within(ctx, row, input.readyAt)
  const maghrib = await maghribFor(ctx, row)
  if (!maghrib) throw invalid('ready_time', 'Choose a time in the range shown')
  return maghrib
}

/** Alcohol and shisha ahead need the owner's yes, a licence in date at that hour and the right kind of table. */
async function allowsOf(ctx: Ctx, row: Row): Promise<AheadAllows> {
  const rules = await loadRules(ctx)
  const floor = await getFloorPlan(ctx)
  const areas = new Map(floor.areas.map((a) => [a.id, a]))
  const mine = floor.tables.filter((t) => row.tableIds.includes(t.id))
  const all = (test: (a: { licensed: boolean; smoking: boolean }) => boolean) =>
    mine.length > 0 && mine.every((t) => test(areas.get(t.areaId) ?? { licensed: false, smoking: false }))
  const at = new Date(row.startsAt)
  const served = async (kind: 'alcohol' | 'shisha') => (await mayServe(ctx, { kind, at })).allowed
  return {
    alcohol: rules.aheadAlcohol && all((a) => a.licensed) && (await served('alcohol')),
    shisha: rules.aheadShisha && all((a) => a.smoking) && (await served('shisha')),
  }
}

async function within(ctx: Ctx, row: Row, readyAt: string): Promise<string> {
  const { earliest, latest } = await window(ctx, row)
  const at = Date.parse(readyAt)
  if (at < earliest || at > latest) throw invalid('ready_time', 'Choose a time in the range shown')
  return new Date(at).toISOString()
}

/** The order as it stands after what was credited: a dish given back is no longer on it. */
async function standing(ctx: Ctx, orderId: string) {
  const order = await aheadOrder(ctx, orderId)
  if (!order.invoiceId) return order
  const { invoice, creditNotes, left } = await getInvoice(ctx, order.invoiceId)
  return {
    ...order,
    lines: order.lines.filter((l) => (left[l.id] ?? 0) > 0),
    totalFils: invoice.totals.totalFils - creditNotes.reduce((s, n) => s + n.totals.totalFils, 0),
  }
}

export async function orderAheadView(ctx: Ctx, row: Row): Promise<OrderAhead> {
  const { earliest, latest } = await window(ctx, row)
  const order = row.aheadOrderId ? await standing(ctx, row.aheadOrderId) : null
  const open = await canOrderAhead(ctx, row)
  if (!open && !order) throw conflict('ahead_off', 'Ordering ahead is not open for this booking')
  const rule = ruleOf(row)
  return {
    menu: await aheadMenu(ctx, await allowsOf(ctx, row)),
    earliest: new Date(earliest).toISOString(),
    latest: new Date(latest).toISOString(),
    freeHours: order?.state === 'paid' && rule ? rule.freeHours : (await loadRules(ctx)).aheadFreeHours,
    maghrib: await maghribFor(ctx, row),
    order,
  }
}

export async function sendAhead(
  ctx: Ctx,
  row: Row,
  input: BodyOf<typeof reservationsApi.myOrderSend>,
  returnPath: string,
): Promise<{ payUrl: string }> {
  if (!(await canOrderAhead(ctx, row))) {
    throw conflict('ahead_off', 'Ordering ahead is not open for this booking')
  }
  if (row.aheadOrderId) {
    const before = await aheadOrder(ctx, row.aheadOrderId)
    if (before.state === 'paid' && row.aheadRefund !== 'done') {
      throw conflict('ahead_paid', 'You have already ordered ahead')
    }
    // An order left unpaid is replaced by what the guest chose now.
    if (before.state === 'unpaid') await withdrawAheadOrder(ctx, row.aheadOrderId)
  }
  const rules = await loadRules(ctx)
  const names = (await listTables(ctx)).filter((t) => row.tableIds.includes(t.id)).map((t) => t.name)
  const allows = await allowsOf(ctx, row)
  const age = ageOfChoice(await aheadMenu(ctx, allows), input.lines)
  ageNeeded(age, Math.max(input.confirmedAge ?? 0, row.ageConfirmed ?? 0))
  const made = await placeAheadOrder(ctx, {
    allows,
    lines: input.lines,
    readyAt: await wanted(ctx, row, input),
    atMaghrib: input.atMaghrib,
    customerName: [row.name, names.join(', ')].filter(Boolean).join(' · '),
    phone: row.phone,
    allergic: row.allergies as never,
    payBy: new Date(ctx.now.getTime() + rules.holdMinutes * MINUTE).toISOString(),
  })
  await ctx.tx
    .updateTable('reservations.reservation')
    .set({
      aheadOrderId: made.orderId,
      aheadRefund: null,
      aheadRule: JSON.stringify({
        freeHours: rules.aheadFreeHours,
        acceptedAt: ctx.now.toISOString(),
        startsAt: row.startsAt,
      }),
    })
    .where('id', '=', row.id)
    .execute()
  return payAheadOrder(ctx, made.orderId, returnPath, input.language)
}

export async function retimeAhead(
  ctx: Ctx,
  row: Row,
  input: { readyAt: string; atMaghrib?: boolean | undefined },
): Promise<void> {
  if (!row.aheadOrderId || row.status !== 'booked') {
    throw conflict('ahead_off', 'Ordering ahead is not open for this booking')
  }
  await moveAheadOrder(ctx, row.aheadOrderId, await wanted(ctx, row, input), input.atMaghrib)
}

/** The bill ahead was paid: it counts towards what the table agreed to spend. */
export async function noteAheadPaid(ctx: Ctx, orderId: string, totalFils: number): Promise<void> {
  const row = await ctx.tx
    .updateTable('reservations.reservation')
    .set({ aheadFils: totalFils })
    .where('aheadOrderId', '=', orderId)
    .returningAll()
    .executeTakeFirst()
  if (!row) return
  await keepMinimum(ctx, row)
  await ctx.live('reservations', { id: row.id })
}

/** The guest's own cancellation gives money back only within the rule they accepted before paying. */
export function guestGetsBack(row: Row, now: Date): boolean {
  const rule = ruleOf(row)
  const hours = rule?.freeHours ?? null
  // Counted from the time that was paid for: moving the booking later buys no new free time.
  const start = Math.min(Date.parse(rule?.startsAt ?? row.startsAt), Date.parse(row.startsAt))
  return hours !== null && now.getTime() <= start - hours * 60 * MINUTE
}

/**
 * A booking that is off takes its food with it. Money goes back when the venue cancels, or within the rule the guest
 * accepted; it is sent by itself once the cancellation is saved (`refundAhead`).
 */
export async function endAhead(
  ctx: Ctx,
  row: Row,
  action: 'cancel' | 'no_show',
  venueCancels: boolean,
): Promise<void> {
  if (!row.aheadOrderId) return
  const order = await aheadOrder(ctx, row.aheadOrderId)
  if (order.state === 'cancelled') return
  const { started } = await withdrawAheadOrder(ctx, row.aheadOrderId)
  if (order.state !== 'paid') return
  const due = action === 'cancel' && (venueCancels || guestGetsBack(row, ctx.now))
  if (due) {
    await ctx.tx
      .updateTable('reservations.reservation')
      .set({ aheadRefund: 'due' })
      .where('id', '=', row.id)
      .execute()
  }
  if (!started) return
  await ctx.notify({
    kind: 'reservations.ahead_started',
    severity: 'warning',
    permission: 'reservations.manage',
    params: { name: row.name },
    link: `/host?date=${row.businessDay}`,
    dedupeKey: `reservations.ahead:${row.id}`,
  })
}

/**
 * A party brought back gets the food it paid for: cooked again for its time, as long as that is still the day it was
 * for and the law allows it. Otherwise the money goes back by itself. Nothing happens where it already did.
 */
export async function bringFoodBack(ctx: Ctx, id: string): Promise<void> {
  if (!ctx.branchId || !(await runsThisBranch(ctx))) return
  await lockBook(ctx)
  const row = await getRow(ctx, id)
  // Money already on its way back buys no food.
  if (!row.aheadOrderId || row.aheadRefund !== null) return
  const order = await aheadOrder(ctx, row.aheadOrderId)
  if (order.state !== 'paid') return
  if (row.businessDay === (await today(ctx))) {
    await sql`savepoint bring_food_back`.execute(ctx.tx)
    try {
      await restoreAheadOrder(ctx, row.aheadOrderId)
      await sql`release savepoint bring_food_back`.execute(ctx.tx)
      return
    } catch (error) {
      if (!(error instanceof AppError)) throw error
      await sql`rollback to savepoint bring_food_back`.execute(ctx.tx)
    }
  }
  const owed = (await standing(ctx, row.aheadOrderId)).totalFils
  await ctx.tx
    .updateTable('reservations.reservation')
    .set({ aheadRefund: 'due' })
    .where('id', '=', id)
    .execute()
  await refundAhead(ctx, id)
  await keepMinimum(ctx, await getRow(ctx, id))
  if (owed <= 0) return
  await ctx.notify({
    kind: 'reservations.ahead_take_again',
    severity: 'warning',
    permission: 'reservations.manage',
    params: { name: row.name },
    link: `/host?date=${row.businessDay}`,
    dedupeKey: `reservations.ahead_again:${row.id}`,
  })
}

/** Sends back what is due. Runs as often as it is asked and pays once: the request is named after the order. */
export async function refundAhead(ctx: Ctx, id: string): Promise<void> {
  if (!ctx.branchId || !(await runsThisBranch(ctx))) return
  await lockBook(ctx)
  const row = await getRow(ctx, id)
  if (row.aheadRefund !== 'due' || !row.aheadOrderId) return
  const order = await aheadOrder(ctx, row.aheadOrderId)
  // All of it may have been given back already, as things the venue could not serve.
  if (order.invoiceId && (await standing(ctx, row.aheadOrderId)).totalFils > 0) {
    await creditInvoice(ctx, order.invoiceId, {
      refundId: row.aheadOrderId,
      reason: 'Booking cancelled: paid ahead',
      byItself: true,
    })
  }
  await ctx.tx
    .updateTable('reservations.reservation')
    .set({ aheadRefund: 'done', aheadFils: 0 })
    .where('id', '=', id)
    .execute()
  await ctx.live('reservations', { id })
}

export async function aheadOfBooking(ctx: Ctx, id: string) {
  const row = await getRow(ctx, id)
  if (!row.aheadOrderId) return { order: null, idNeeded: false }
  const order = await standing(ctx, row.aheadOrderId)
  const idNeeded = order.state === 'paid' && (await aheadWaitsForId(ctx, row.aheadOrderId))
  return { order, idNeeded }
}

export async function idSeen(
  ctx: Ctx,
  id: string,
  document: BodyOf<typeof reservationsApi.aheadIdSeen>['document'],
) {
  const row = await getRow(ctx, id)
  if (!row.aheadOrderId) throw conflict('nothing_held', 'Nothing is being held')
  await aheadIdSeen(ctx, row.aheadOrderId, document)
  await ctx.live('reservations', { id })
  return { ok: true as const }
}

/** The venue cannot serve something that was paid: it is credited and its money sent back at once. */
export async function cannotServe(
  ctx: Ctx,
  id: string,
  input: BodyOf<typeof reservationsApi.aheadCannotServe>,
) {
  await lockBook(ctx)
  const row = await getRow(ctx, id)
  const order = row.aheadOrderId ? await aheadOrder(ctx, row.aheadOrderId) : null
  if (!row.aheadOrderId || order?.state !== 'paid' || !order.invoiceId) {
    throw conflict('nothing_to_pay', 'There is nothing paid ahead')
  }
  const { owedFils } = await creditInvoice(ctx, order.invoiceId, {
    refundId: input.requestId,
    lines: input.lineIds.map((lineId) => ({ lineId })),
    reason: 'The venue cannot serve it',
    byItself: true,
  })
  await dropAheadLines(ctx, row.aheadOrderId, input.lineIds)
  const left = (await standing(ctx, row.aheadOrderId)).totalFils
  const after = await ctx.tx
    .updateTable('reservations.reservation')
    .set({ aheadFils: left, ...(input.message ? { venueNote: input.message } : {}) })
    .where('id', '=', id)
    .returningAll()
    .executeTakeFirstOrThrow()
  await keepMinimum(ctx, after)
  await ctx.audit('reservations.cannot_serve', {
    entity: 'reservation',
    entityId: id,
    details: { name: row.name, owedFils },
  })
  await ctx.emit('reservations.changed', {
    ...toEvent(after),
    message:
      input.message ?? 'Something you ordered cannot be served. Its money is being sent back to your card',
  })
  await ctx.live('reservations', { id })
  return { ok: true as const }
}
