import type { ShishaBoard, ShishaEnd, ShishaSession, ShishaStart } from '@mubinflow/contracts'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { mayServe } from '../../compliance/index.ts'
import { addDiscount, openOrder, orderView } from '../../ordering/index.ts'
import { refundDeposit, takeDeposit, takePayment } from '../../payments/index.ts'
import { houseItems } from './house.ts'
import { addOpenPrice, openCheckOf, readSettings } from './shared.ts'

const addMinutes = (date: Date, minutes: number) => new Date(date.getTime() + minutes * 60_000).toISOString()

/**
 * Whether each session is on its bill. Pipes on a bill count for its sessions in the order they started, so two
 * sessions on a bill with one shisha leave the second uncharged.
 */
async function billingOf(ctx: Ctx, orderId: string | null, sessionId: string) {
  if (!orderId) return { orderId: null, orderNumber: null, billing: 'no_order' as const }
  const view = await orderView(ctx, orderId)
  if (view.status === 'cancelled') return { orderId: null, orderNumber: null, billing: 'no_order' as const }
  const sessions = await ctx.tx
    .selectFrom('nightlife.shishaSession')
    .select('id')
    .where('branchId', '=', ctx.branch)
    .where('orderId', '=', orderId)
    .orderBy('startedAt')
    .orderBy('id')
    .execute()
  const pipes = view.lines
    .filter((l) => l.type === 'shisha' && (l.state === 'sent' || l.state === 'draft'))
    .reduce((sum, l) => sum + l.qty / 1000, 0)
  const billed = sessions.findIndex((s) => s.id === sessionId) < pipes
  const billing = !billed ? 'not_billed' : view.status === 'closed' ? 'paid' : 'billed'
  return { orderId, orderNumber: view.number, billing: billing as 'not_billed' | 'billed' | 'paid' }
}

/** The bill a session may go on: one of this branch's that is still open. */
async function openBill(ctx: Ctx, orderId: string) {
  const view = await orderView(ctx, orderId)
  if (view.status !== 'open') throw conflict('bill_closed', 'That bill is already closed')
}

const running = (ctx: Ctx) =>
  ctx.tx
    .selectFrom('nightlife.shishaSession')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('endedAt', 'is', null)
    .orderBy('nextCoalAt')
    .execute()

export async function shishaBoard(ctx: Ctx): Promise<ShishaBoard> {
  const rows = await running(ctx)
  const rounds =
    rows.length === 0
      ? []
      : await ctx.tx
          .selectFrom('nightlife.coalRound')
          .select('sessionId')
          .where(
            'sessionId',
            'in',
            rows.map((r) => r.id),
          )
          .execute()
  const now = ctx.now.toISOString()
  const settings = await readSettings(ctx)
  const serving = await mayServe(ctx, { kind: 'shisha' })
  const bills = new Map<string, Awaited<ReturnType<typeof billingOf>>>()
  for (const r of rows) bills.set(r.id, await billingOf(ctx, r.orderId, r.id))
  const sessions: ShishaSession[] = rows.map((r) => ({
    ...(bills.get(r.id) as Awaited<ReturnType<typeof billingOf>>),
    id: r.id,
    label: r.label,
    flavour: r.flavour,
    seats: r.seats,
    zone: r.zone,
    startedAt: r.startedAt,
    endsBy: r.endsBy,
    nextCoalAt: r.nextCoalAt,
    coalRounds: rounds.filter((c) => c.sessionId === r.id).length,
    depositFils: r.depositState === 'held' ? r.depositFils : 0,
    coalDue: r.nextCoalAt <= now,
    overTime: r.endsBy <= now,
  }))
  return {
    sessions,
    seatsUsed: rows.reduce((s, r) => s + r.seats, 0),
    seatLimit: settings.shishaSeats,
    zones: settings.shishaZones.map((z) => ({
      ...z,
      used: rows.filter((r) => r.zone === z.name).reduce((s, r) => s + r.seats, 0),
    })),
    flavours: settings.flavours,
    depositFils: settings.shishaDepositFils,
    allowed: serving.allowed,
    reason: serving.reason,
  }
}

export async function startShisha(ctx: Ctx, input: z.output<typeof ShishaStart>): Promise<string> {
  const serving = await mayServe(ctx, { kind: 'shisha' })
  if (!serving.allowed) throw conflict(`serve_${serving.reason}`, 'Shisha may not be served now')
  if (!input.ageChecked) {
    throw invalid('age_not_checked', 'Check that everyone is 18 or older')
  }
  if (input.deposit) ctx.require('payments.take')
  if (input.orderId) await openBill(ctx, input.orderId)
  const settings = await readSettings(ctx)
  if (settings.shishaSeats === 0) {
    throw invalid('no_seat_limit', 'Enter the number of seats on your shisha permit first')
  }
  // Two people starting sessions cannot go past the permit together.
  await ctx.lock(`nightlife.shisha:${ctx.branch}`)
  const open = await running(ctx)
  const used = open.reduce((s, r) => s + r.seats, 0)
  const zone = settings.shishaZones.find((z) => z.name === input.zone)
  if (settings.shishaZones.length > 0) {
    if (!zone) throw invalid('zone_needed', 'Choose the zone of the smoking area')
    const inZone = open.filter((r) => r.zone === zone.name).reduce((s, r) => s + r.seats, 0)
    if (inZone + input.seats > zone.seats) {
      throw conflict('no_seats_in_zone', 'This zone of the smoking area is full', {
        free: Math.max(0, zone.seats - inZone),
      })
    }
  }
  if (used + input.seats > settings.shishaSeats) {
    throw conflict('no_seats_left', 'Your permit allows no more shisha seats', {
      free: Math.max(0, settings.shishaSeats - used),
    })
  }
  const id = ctx.newId()
  await ctx.tx
    .insertInto('nightlife.shishaSession')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      label: input.label,
      flavour: input.flavour,
      seats: input.seats,
      zone: zone?.name ?? null,
      orderId: input.orderId ?? null,
      startedAt: ctx.now.toISOString(),
      endsBy: addMinutes(ctx.now, settings.sessionMinutes),
      coalEveryMinutes: settings.coalEveryMinutes,
      nextCoalAt: addMinutes(ctx.now, settings.coalEveryMinutes),
      ...(input.deposit
        ? {
            depositPaymentId: input.deposit.paymentId,
            depositFils: input.deposit.amountFils,
            depositState: 'held',
          }
        : {}),
    })
    .execute()
  if (input.deposit) {
    await takeDeposit(ctx, { ...input.deposit, detail: `Shisha ${input.label}` })
  }
  await ctx.audit('nightlife.shisha_started', {
    entity: 'session',
    entityId: id,
    details: { label: input.label, seats: input.seats },
  })
  await ctx.live('nightlife')
  return id
}

async function lockSession(ctx: Ctx, id: string) {
  const row = await ctx.tx
    .selectFrom('nightlife.shishaSession')
    .selectAll()
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .forUpdate()
    .executeTakeFirst()
  if (!row) throw notFound('Session')
  if (row.endedAt) throw conflict('session_over', 'This session is over')
  return row
}

export async function setShishaOrder(ctx: Ctx, id: string, orderId: string): Promise<void> {
  await lockSession(ctx, id)
  await openBill(ctx, orderId)
  await ctx.tx.updateTable('nightlife.shishaSession').set({ orderId }).where('id', '=', id).execute()
  await ctx.live('nightlife')
}

export async function coalDone(ctx: Ctx, id: string): Promise<void> {
  const session = await lockSession(ctx, id)
  await ctx.tx
    .insertInto('nightlife.coalRound')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      sessionId: id,
      at: ctx.now.toISOString(),
      byName: ctx.actor.name,
    })
    .execute()
  await ctx.tx
    .updateTable('nightlife.shishaSession')
    .set({ nextCoalAt: addMinutes(ctx.now, session.coalEveryMinutes) })
    .where('id', '=', id)
    .execute()
  await ctx.live('nightlife')
}

/**
 * Keeping a deposit is a sale like any other: a bill for it, invoiced with VAT and paid out of the deposit.
 */
async function keepDeposit(ctx: Ctx, depositId: string, label: string, fils: number): Promise<void> {
  const ids = await houseItems(ctx)
  const { order } = await openOrder(ctx, { channel: 'counter', customerName: label })
  await addOpenPrice(ctx, order.id, ids.keptDeposit, 1, fils)
  let view = await orderView(ctx, order.id)
  if (view.totals.totalFils > fils) {
    // The venue's charges come on top of prices: the line is brought down so the bill is what was held.
    const line = view.lines.reduce((sum, l) => sum + l.amountFils, 0)
    await addDiscount(
      ctx,
      order.id,
      {
        lineId: null,
        kind: 'amount',
        value: Math.ceil(((view.totals.totalFils - fils) * line) / view.totals.totalFils),
        reason: 'Deposit kept, charges included',
      },
      { paidFor: true },
    )
    view = await orderView(ctx, order.id)
  }
  const check = openCheckOf(view)
  if (!check) throw conflict('check_changed', 'The bill was split again. Look at it once more')
  await takePayment(ctx, check.id, {
    paymentId: ctx.newId(),
    method: 'deposit',
    depositId,
    amountFils: check.openFils,
    tipFils: 0,
  })
}

export async function endShisha(ctx: Ctx, id: string, input: ShishaEnd): Promise<void> {
  const session = await lockSession(ctx, id)
  let depositState = session.depositState
  if (session.depositState === 'held' && session.depositPaymentId) {
    if (!input.deposit) throw invalid('deposit_decide', 'Say whether the deposit goes back or is kept')
    // Money leaving the drawer or a guest's money kept: as any refund, by somebody allowed to.
    await ctx.allow('payments.refund')
    if (input.deposit === 'return') {
      await refundDeposit(ctx, session.depositPaymentId, {
        refundId: ctx.newId(),
        reason: 'Shisha deposit returned',
        cardDone: true,
      })
      depositState = 'returned'
    } else {
      await keepDeposit(ctx, session.depositPaymentId, session.label, session.depositFils)
      depositState = 'kept'
    }
    await ctx.audit(`nightlife.deposit_${depositState}`, {
      entity: 'session',
      entityId: id,
      details: { label: session.label, amountFils: session.depositFils },
    })
  }
  await ctx.tx
    .updateTable('nightlife.shishaSession')
    .set({ endedAt: ctx.now.toISOString(), depositState })
    .where('id', '=', id)
    .execute()
  const { billing } = await billingOf(ctx, session.orderId, id)
  if (billing === 'no_order' || billing === 'not_billed') {
    await ctx.notify({
      kind: 'nightlife.shisha_unbilled',
      severity: 'warning',
      permission: 'nightlife.manage',
      params: { name: session.label },
      link: '/pos/shisha',
      dedupeKey: `nightlife.shisha_unbilled:${id}`,
    })
  }
  await ctx.live('nightlife')
}

/** Tells the floor once about each coal round that is due and about sessions past their time. */
export async function remindCoal(ctx: Ctx): Promise<void> {
  const now = ctx.now.toISOString()
  for (const session of await running(ctx)) {
    if (session.nextCoalAt <= now) {
      await ctx.notify({
        kind: 'nightlife.coal',
        permission: 'nightlife.floor',
        params: { name: session.label },
        link: '/pos/shisha',
        dedupeKey: `nightlife.coal:${session.id}:${session.nextCoalAt}`,
      })
    }
    if (session.endsBy <= now) {
      await ctx.notify({
        kind: 'nightlife.session_over',
        permission: 'nightlife.floor',
        params: { name: session.label },
        link: '/pos/shisha',
        dedupeKey: `nightlife.session_over:${session.id}`,
      })
    }
  }
}
