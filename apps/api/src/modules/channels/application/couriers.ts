/**
 * Riders of other companies for an order with an address, beside our own drivers. The delivery row is the same one,
 * so the board and the guest's tracking page follow either. The cost is kept on the booking, where the profit of
 * the order is worked out, and the courier's invoice is compared with it.
 */
import type {
  CourierAccount,
  CourierAccountInput,
  CourierCost,
  CourierInvoiceInput,
  CourierInvoiceResult,
  CourierJob,
  CourierJobState,
  CourierOffer,
  CourierProvider,
} from '@mubinflow/contracts'
import { CourierRule } from '@mubinflow/contracts'
import { businessDay, parseAed } from '@mubinflow/core'
import type { Selectable } from 'kysely'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { newToken } from '../../../platform/crypto.ts'
import { json } from '../../../platform/db.ts'
import type { DB } from '../../../platform/db-types.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { runsThisBranch } from '../../../platform/responsibility.ts'
import { vehiclePermitCheck } from '../../compliance/index.ts'
import { getBranch } from '../../identity/index.ts'
import { type DeliveryOrder, deliveryOrders, handOverFood } from '../../ordering/index.ts'
import { expectedCost } from '../../stock/index.ts'
import { type Offer, ranked, serves } from '../domain/courier-choice.ts'
import { dispatchBlock, middayBlocked } from '../domain/rules.ts'
import type { Courier, CourierStatus, CourierTrip } from '../infrastructure/couriers.ts'
import { courierFor, courierSummary, saveCourierConnection } from './courier-connections.ts'
import { driverRules, minutesBetween, transitRule } from './drivers.ts'
import { stableId } from './shared.ts'

type JobRow = Selectable<DB['channels.courierJob']>

/** A booking in one of these is over: another may be made. */
const OVER: CourierJobState[] = ['cancelled', 'failed']

const today = async (ctx: Ctx) => businessDay(ctx.now, (await getBranch(ctx, ctx.branch)).closingHour)

export async function courierAccounts(ctx: Ctx): Promise<CourierAccount[]> {
  const rows = await ctx.tx
    .selectFrom('channels.courier')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .orderBy('name')
    .orderBy('id')
    .execute()
  return Promise.all(
    rows.map(async (r) => ({
      id: r.id,
      name: r.name,
      provider: r.provider as CourierProvider,
      auto: r.auto,
      areas: r.areas,
      etaMinutes: r.etaMinutes,
      priority: r.priority,
      active: r.active,
      ...(await courierSummary(ctx, r.id)),
      usable: (await courierFor(ctx, r)) !== null,
    })),
  )
}

export async function saveCourier(
  ctx: Ctx,
  id: string,
  input: z.output<typeof CourierAccountInput>,
): Promise<void> {
  const values = {
    name: input.name,
    provider: input.provider,
    auto: input.auto,
    active: input.active,
    areas: input.areas,
    etaMinutes: input.etaMinutes,
    priority: input.priority,
  }
  await ctx.tx
    .insertInto('channels.courier')
    .values({ id, companyId: ctx.companyId, branchId: ctx.branch, ...values })
    .onConflict((c) => c.column('id').doUpdateSet(values).where('channels.courier.branchId', '=', ctx.branch))
    .execute()
  await saveCourierConnection(ctx, id, input.provider, input.fields)
  await ctx.audit('channels.courier_saved', {
    entity: 'courier',
    entityId: id,
    details: { name: input.name },
  })
  await ctx.live('channels')
}

async function accountOf(ctx: Ctx, id: string): Promise<{ name: string; courier: Courier }> {
  const row = await ctx.tx
    .selectFrom('channels.courier')
    .selectAll()
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()
  if (!row?.active) throw notFound('Courier')
  const courier = await courierFor(ctx, row)
  if (!courier) throw invalid('courier_not_here', 'This courier is not set up on this system')
  return { name: row.name, courier }
}

const RULE = 'channels.courier_rule'
export const courierRule = (ctx: Ctx) => ctx.setting(RULE, CourierRule, 'cheapest')

export async function saveCourierRule(ctx: Ctx, rule: CourierRule): Promise<void> {
  await ctx.saveSetting(RULE, rule, ctx.branch)
  await ctx.audit('channels.courier_rule_saved', { details: { rule } })
  await ctx.live('channels')
}

/**
 * Every courier that could be asked about this order, best first by the venue's rule, then those that cannot, with
 * why. "onlyAuto" keeps to those the venue lets be called by themselves.
 */
async function offersFor(ctx: Ctx, order: DeliveryOrder, onlyAuto = false) {
  const rows = await ctx.tx
    .selectFrom('channels.courier')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('active', '=', true)
    .$if(onlyAuto, (q) => q.where('auto', '=', true))
    .orderBy('name')
    .execute()
  const rule = await courierRule(ctx)
  const trip = await tripOf(ctx, order)
  const can: (Offer & { name: string })[] = []
  const cannot: CourierOffer[] = []
  for (const row of rows) {
    const courier = await courierFor(ctx, row)
    if (!courier) continue
    const no = (reason: 'area' | 'no_answer') =>
      cannot.push({ courierId: row.id, name: row.name, feeFils: null, etaMinutes: null, reason })
    if (!serves(row.areas, order.address)) {
      no('area')
      continue
    }
    const quote = await courier.quote(trip).catch(() => null)
    if (!quote) {
      no('no_answer')
      continue
    }
    can.push({
      courierId: row.id,
      name: row.name,
      feeFils: quote.feeFils,
      etaMinutes: row.etaMinutes ?? quote.etaMinutes,
      priority: row.priority,
    })
  }
  return { rule, can: ranked(can, rule), cannot }
}

export async function courierOffers(ctx: Ctx, orderId: string) {
  const { rule, can, cannot } = await offersFor(ctx, await takeable(ctx, orderId))
  return {
    rule,
    offers: [...can.map(({ priority: _, ...offer }) => ({ ...offer, reason: null })), ...cannot],
  }
}

/** Books the first of the ranked couriers that accepts, and says which. Null when there was nobody to ask. */
async function bookFirst(ctx: Ctx, orderId: string, offers: (Offer & { name: string })[], upToFils: number) {
  for (const offer of offers.filter((o) => o.feeFils <= upToFils)) {
    try {
      // A refusal comes before anything is written, so the next one can be asked in the same breath.
      await bookCourier(ctx, orderId, offer.courierId, offer.feeFils)
      return { courierName: offer.name, feeFils: offer.feeFils }
    } catch (error) {
      if ((error as { code?: string }).code !== 'courier_no_answer') throw error
      await ctx.audit('channels.courier_refused', {
        entity: 'order',
        entityId: orderId,
        details: { courier: offer.name },
      })
    }
  }
  return null
}

export async function bookBestCourier(ctx: Ctx, orderId: string, upToFils: number) {
  await ownBranch(ctx)
  await ctx.lock(`channels.delivery:${orderId}`)
  if (await jobOf(ctx, orderId))
    throw conflict('courier_booked_already', 'A rider is booked for this order already')
  const { can } = await offersFor(ctx, await takeable(ctx, orderId))
  const booked = await bookFirst(ctx, orderId, can, upToFils)
  if (!booked)
    throw conflict('courier_nobody', 'No courier took the order at this price. Ask again or use a driver')
  return booked
}

/** The booking that still counts for an order, if any. */
export const jobOf = (ctx: Ctx, orderId: string) =>
  ctx.tx
    .selectFrom('channels.courierJob')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('orderId', '=', orderId)
    .where('state', 'not in', OVER)
    .executeTakeFirst()

export async function jobViews(ctx: Ctx, orderIds: readonly string[]): Promise<Map<string, CourierJob>> {
  if (orderIds.length === 0) return new Map()
  const rows = await ctx.tx
    .selectFrom('channels.courierJob as j')
    .innerJoin('channels.courier as c', 'c.id', 'j.courierId')
    .selectAll('j')
    .select('c.name as courierName')
    .where('j.orderId', 'in', [...orderIds])
    .where('j.state', 'not in', OVER)
    .execute()
  return new Map(
    rows.map((row) => {
      const rider = row.rider as CourierStatus['rider']
      const proof = row.proof as CourierStatus['proof']
      return [
        row.orderId,
        {
          courierId: row.courierId,
          courierName: row.courierName,
          reference: row.reference,
          state: row.state as CourierJobState,
          quotedFils: row.quotedFils,
          costFils: row.costFils,
          riderName: rider?.name ?? null,
          riderPhone: rider?.phone ?? null,
          lat: rider?.lat ?? null,
          lng: rider?.lng ?? null,
          trackingUrl: row.trackingUrl,
          proofReceivedBy: proof?.receivedBy ?? null,
          proofAt: proof?.at ?? null,
        },
      ]
    }),
  )
}

/** The order, when a courier may take it: paid, with an address, and not already on its way with somebody. */
async function takeable(ctx: Ctx, orderId: string): Promise<DeliveryOrder> {
  const [order] = await deliveryOrders(ctx, { businessDay: await today(ctx), ids: [orderId] })
  if (!order) throw notFound('Order')
  if (order.openFils > 0) {
    throw conflict('courier_no_cash', 'Take payment first: a courier brings no cash back')
  }
  const delivery = await ctx.tx
    .selectFrom('channels.delivery')
    .select(['state', 'driverId'])
    .where('branchId', '=', ctx.branch)
    .where('orderId', '=', orderId)
    .executeTakeFirst()
  if (delivery?.state === 'out' || delivery?.state === 'delivered') {
    throw conflict('delivery_under_way', 'This order has already left')
  }
  if (delivery?.state === 'assigned') {
    throw conflict('has_driver', 'Take the order off its driver first')
  }
  return order
}

const tripOf = async (ctx: Ctx, order: DeliveryOrder): Promise<CourierTrip> => ({
  pickup: (await getBranch(ctx, ctx.branch)).address ?? '',
  dropOff: order.address,
  customerName: order.customerName,
  phone: order.phone,
  orderNumber: order.number,
  valueFils: order.netFils,
})

/** A courier that does not answer, or says no, is said in words rather than as a fault of ours. */
async function asked<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call()
  } catch {
    throw conflict('courier_no_answer', 'The courier company did not accept this. Try again or use a driver')
  }
}

export async function quoteCourier(ctx: Ctx, orderId: string, courierId: string) {
  const order = await takeable(ctx, orderId)
  const { courier } = await accountOf(ctx, courierId)
  const trip = await tripOf(ctx, order)
  return asked(() => courier.quote(trip))
}

async function ownBranch(ctx: Ctx): Promise<void> {
  if (!(await runsThisBranch(ctx)))
    throw conflict('branch_elsewhere', 'This branch takes its orders on its own server')
}

export async function bookCourier(
  ctx: Ctx,
  orderId: string,
  courierId: string,
  /** The price the person saw. */
  feeFils: number,
): Promise<void> {
  await ownBranch(ctx)
  await ctx.lock(`channels.delivery:${orderId}`)
  if (await jobOf(ctx, orderId)) return
  const order = await takeable(ctx, orderId)
  const { name, courier } = await accountOf(ctx, courierId)
  const trip = await tripOf(ctx, order)
  const quote = await asked(() => courier.quote(trip))
  if (quote.feeFils !== feeFils) {
    throw conflict('courier_price_changed', 'The price has changed. Ask again', { feeFils: quote.feeFils })
  }
  const id = ctx.newId()
  const booked = await asked(() => courier.order(trip, id, ctx.now))
  const cost = await expectedCost(ctx, order.sold)
  await ctx.tx
    .insertInto('channels.courierJob')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      courierId,
      orderId,
      orderNumber: order.number,
      reference: booked.reference,
      state: 'booked',
      quotedFils: quote.feeFils,
      costFils: quote.feeFils,
      trackingUrl: booked.trackingUrl,
      salesFils: order.netFils,
      foodFils: cost.costFils,
      costIncomplete: cost.lines.some((l) => l.incomplete),
      businessDay: await today(ctx),
      bookedAt: ctx.now.toISOString(),
    })
    .execute()
  await setDelivery(ctx, order, 'assigned')
  await ctx.audit('channels.courier_booked', {
    entity: 'order',
    entityId: orderId,
    details: { number: order.number, courier: name, feeFils: quote.feeFils },
  })
  await ctx.live('channels')
}

export async function cancelCourier(ctx: Ctx, orderId: string): Promise<void> {
  await ownBranch(ctx)
  await ctx.lock(`channels.delivery:${orderId}`)
  const job = await jobOf(ctx, orderId)
  if (!job) return
  if (job.state === 'picked_up' || job.state === 'delivered') {
    throw conflict('courier_has_food', 'The rider has the food already')
  }
  const { courier } = await accountOf(ctx, job.courierId)
  await asked(() => courier.cancel(job.reference))
  await ctx.tx
    .updateTable('channels.courierJob')
    .set({ state: 'cancelled', costFils: 0, closedAt: ctx.now.toISOString() })
    .where('id', '=', job.id)
    .execute()
  await ctx.tx
    .updateTable('channels.delivery')
    .set({ state: 'waiting', assignedAt: null })
    .where('branchId', '=', ctx.branch)
    .where('orderId', '=', orderId)
    .execute()
  await ctx.audit('channels.courier_cancelled', {
    entity: 'order',
    entityId: orderId,
    details: { number: job.orderNumber },
  })
  await ctx.live('channels')
}

/** The delivery as the board and the guest's tracking page know it. */
async function setDelivery(ctx: Ctx, order: DeliveryOrder, state: 'assigned') {
  const values = {
    driverId: null,
    state,
    assignedAt: ctx.now.toISOString(),
    address: order.address,
    customerName: order.customerName,
    phone: order.phone,
    reason: null,
  }
  await ctx.tx
    .insertInto('channels.delivery')
    .values({
      ...values,
      id: await stableId(ctx, 'delivery', order.id),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      orderId: order.id,
      orderNumber: order.number,
      trackingToken: newToken(),
    })
    .onConflict((c) => c.column('id').doUpdateSet(values))
    .execute()
}

const DELIVERY_OF: Record<CourierJobState, 'waiting' | 'assigned' | 'out' | 'delivered' | 'failed'> = {
  booked: 'assigned',
  rider_assigned: 'assigned',
  picked_up: 'out',
  delivered: 'delivered',
  cancelled: 'waiting',
  failed: 'failed',
}

/** Another company's rider is held to the same time on the road as our own: recorded when the food was out too long. */
async function noteSlowCourier(ctx: Ctx, job: JobRow, status: CourierStatus, state: 'delivered' | 'failed') {
  const row = await ctx.tx
    .selectFrom('channels.delivery')
    .select(['id', 'outAt'])
    .where('branchId', '=', ctx.branch)
    .where('orderId', '=', job.orderId)
    .executeTakeFirst()
  if (!row?.outAt) return
  const until = (state === 'delivered' ? status.proof?.at : undefined) ?? ctx.now.toISOString()
  const minutes = minutesBetween(row.outAt, Date.parse(until))
  if (!(await transitRule(ctx, false))(minutes)) return
  await ctx.emit('channels.delivery_overtime', {
    deliveryId: row.id,
    orderNumber: job.orderNumber,
    minutes,
    driverName: status.rider?.name ?? '',
  })
}

/** Asks each courier where its rider is, and writes down what changed. */
async function follow(ctx: Ctx, job: JobRow): Promise<void> {
  const row = await ctx.tx
    .selectFrom('channels.courier')
    .select(['id', 'provider'])
    .where('id', '=', job.courierId)
    .executeTakeFirst()
  const courier = row && (await courierFor(ctx, row))
  if (!courier) return
  // No answer, or a state nobody knows: asked again in a minute, and the other orders are followed meanwhile.
  const status = await courier.status(job.reference, ctx.now).catch(() => null)
  if (!status || status.state === job.state) return
  const now = ctx.now.toISOString()
  const over = status.state === 'delivered' || OVER.includes(status.state)
  await ctx.tx
    .updateTable('channels.courierJob')
    .set({
      state: status.state,
      rider: status.rider && json(status.rider),
      proof: status.proof && json(status.proof),
      closedAt: over ? now : null,
    })
    .where('id', '=', job.id)
    .execute()
  const state = DELIVERY_OF[status.state]
  if (state === 'delivered' || state === 'failed') await noteSlowCourier(ctx, job, status, state)
  await ctx.tx
    .updateTable('channels.delivery')
    .set({
      state,
      ...(state === 'out' ? { outAt: now } : {}),
      ...(state === 'delivered' ? { deliveredAt: status.proof?.at ?? now } : {}),
    })
    .where('branchId', '=', ctx.branch)
    .where('orderId', '=', job.orderId)
    .execute()
  if (state === 'out') await handOverFood(ctx, job.orderId)
  if (state === 'failed') {
    await ctx.notify({
      kind: 'channels.delivery_failed',
      severity: 'warning',
      permission: 'channels.dispatch',
      params: { number: job.orderNumber },
      link: '/drivers',
      dedupeKey: `channels.courier_failed:${job.id}`,
    })
  }
  await ctx.live('channels')
}

/**
 * Whether a driver of our own could take one now: active, with a licence that holds, and nothing on the way. Where
 * drivers say when they start and end work, they also have to be at it.
 */
async function driverFree(ctx: Ctx): Promise<boolean> {
  const drivers = await ctx.tx
    .selectFrom('channels.driver')
    .select(['id', 'expires', 'plate', 'middayConsentOn'])
    .where('branchId', '=', ctx.branch)
    .where('active', '=', true)
    .execute()
  const busy = await ctx.tx
    .selectFrom('channels.delivery')
    .select('driverId')
    .where('branchId', '=', ctx.branch)
    .where('state', 'in', ['assigned', 'out'])
    .execute()
  const day = await today(ctx)
  const duty = await ctx.tx
    .selectFrom('channels.driverDuty')
    .select(['driverId', 'endedAt'])
    .where('branchId', '=', ctx.branch)
    .where('startedAt', '>', new Date(ctx.now.getTime() - 86_400_000).toISOString())
    .execute()
  const atWork = new Set(duty.filter((d) => d.endedAt === null).map((d) => d.driverId))
  const { permitNeeded, middayBan } = await driverRules(ctx)
  const unpermitted = await vehiclePermitCheck(ctx)
  return drivers.some(
    (d) =>
      (duty.length === 0 || atWork.has(d.id)) &&
      !busy.some((b) => b.driverId === d.id) &&
      // Somebody who may not be sent out is not a free driver: a courier is called instead.
      dispatchBlock(d.expires as Record<string, string>, day, permitNeeded) === null &&
      !unpermitted(d.plate) &&
      !middayBlocked(ctx.now, d.middayConsentOn, middayBan),
  )
}

/** How long before a wanted time a rider is called. */
const AHEAD_MS = 40 * 60_000

/** The venue's rule: call a courier for what is paid and waits, while no driver of our own is free. */
async function callByRule(ctx: Ctx): Promise<void> {
  const rule = await ctx.tx
    .selectFrom('channels.courier')
    .select('id')
    .where('branchId', '=', ctx.branch)
    .where('active', '=', true)
    .where('auto', '=', true)
    .executeTakeFirst()
  if (!rule || (await driverFree(ctx))) return
  const waiting = await deliveryOrders(ctx, { businessDay: await today(ctx) })
  const taken = await ctx.tx
    .selectFrom('channels.delivery')
    .select('orderId')
    .where('branchId', '=', ctx.branch)
    .where('state', '<>', 'waiting')
    .execute()
  for (const order of waiting) {
    const later = order.dueAt !== null && Date.parse(order.dueAt) - AHEAD_MS > ctx.now.getTime()
    if (order.openFils > 0 || order.gone || later || taken.some((d) => d.orderId === order.id)) continue
    // Nobody accepting is tried again next minute; the board shows the order still waiting.
    const { can } = await offersFor(ctx, order, true)
    await bookFirst(ctx, order.id, can, Number.MAX_SAFE_INTEGER)
  }
}

/** Runs every minute on the server in charge of the branch. */
export async function watchCouriers(ctx: Ctx): Promise<void> {
  const jobs = await ctx.tx
    .selectFrom('channels.courierJob')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('state', 'in', ['booked', 'rider_assigned', 'picked_up'])
    .forUpdate()
    .execute()
  for (const job of jobs) await follow(ctx, job)
  await callByRule(ctx)
}

const invoicedLines = async (ctx: Ctx) => {
  const invoices = await ctx.tx
    .selectFrom('channels.courierInvoice')
    .select(['courierId', 'number', 'lines'])
    .where('branchId', '=', ctx.branch)
    .orderBy('checkedAt')
    .execute()
  const seen = new Map<string, { number: string; billedFils: number }>()
  for (const invoice of invoices) {
    for (const line of invoice.lines as { reference: string; billedFils: number }[]) {
      const key = `${invoice.courierId}:${line.reference}`
      if (!seen.has(key)) seen.set(key, { number: invoice.number, billedFils: line.billedFils })
    }
  }
  return seen
}

/** What each delivery by a courier earned once the food and the rider are paid. */
export async function courierCosts(ctx: Ctx, query: { from: string; to: string }): Promise<CourierCost[]> {
  const jobs = await ctx.tx
    .selectFrom('channels.courierJob as j')
    .innerJoin('channels.courier as c', 'c.id', 'j.courierId')
    .selectAll('j')
    .select('c.name as courierName')
    .where('j.branchId', '=', ctx.branch)
    .where('j.businessDay', '>=', query.from)
    .where('j.businessDay', '<=', query.to)
    .where('j.state', 'not in', OVER)
    .orderBy('j.bookedAt', 'desc')
    .execute()
  const billed = await invoicedLines(ctx)
  return jobs.map((j) => {
    const invoice = billed.get(`${j.courierId}:${j.reference}`)
    return {
      orderId: j.orderId,
      orderNumber: j.orderNumber,
      businessDay: j.businessDay,
      courierName: j.courierName,
      reference: j.reference,
      salesFils: j.salesFils,
      foodFils: j.foodFils,
      courierFils: j.costFils,
      profitFils: j.salesFils - j.foodFils - j.costFils,
      costIncomplete: j.costIncomplete,
      invoiceNumber: invoice?.number ?? null,
      invoicedFils: invoice?.billedFils ?? null,
    }
  })
}

/** Compares a courier's invoice with what was booked, and keeps it, so that nothing is paid for twice. */
export async function checkInvoice(
  ctx: Ctx,
  courierId: string,
  input: z.output<typeof CourierInvoiceInput>,
): Promise<CourierInvoiceResult> {
  await ctx.lock(`channels.courier_invoice:${courierId}`)
  const lines = input.lines.map((l) => ({ reference: l.reference, billedFils: parseAed(l.amount) }))
  const jobs = await ctx.tx
    .selectFrom('channels.courierJob')
    .select(['reference', 'costFils'])
    .where('courierId', '=', courierId)
    .where('branchId', '=', ctx.branch)
    .execute()
  const expected = new Map(jobs.map((j) => [j.reference, j.costFils]))
  const billed = await invoicedLines(ctx)
  const named = new Set<string>()
  const differences: CourierInvoiceResult['differences'] = []
  for (const { reference, billedFils } of lines) {
    const due = expected.get(reference) ?? null
    const twice = billed.has(`${courierId}:${reference}`) || named.has(reference)
    named.add(reference)
    const problem = due === null ? 'unknown' : twice ? 'billed_before' : due !== billedFils ? 'amount' : null
    if (problem) differences.push({ reference, problem, billedFils, expectedFils: due })
  }
  const saved = await ctx.tx
    .insertInto('channels.courierInvoice')
    .values({
      id: input.invoiceId,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      courierId,
      number: input.number,
      lines: json(lines),
      checkedBy: ctx.actor.kind === 'user' ? ctx.actor.id : null,
      checkedAt: ctx.now.toISOString(),
    })
    .onConflict((c) => c.doNothing())
    .returning('id')
    .executeTakeFirst()
  if (!saved) throw conflict('invoice_checked', `Invoice ${input.number} was checked already`)
  await ctx.audit('channels.courier_invoice_checked', {
    entity: 'courier',
    entityId: courierId,
    details: { number: input.number, differences: differences.length },
  })
  await ctx.live('channels')
  return { matched: lines.length - differences.length, differences }
}
