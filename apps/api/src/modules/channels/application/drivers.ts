/**
 * The restaurant's own drivers. Any order with an address can be given to one, whichever module took it. Cash taken at
 * the door is held by the driver until somebody counts it into their own till shift.
 */
import {
  type CourierJob,
  type Delivery,
  type DeliveryState,
  type Driver,
  type DriverDocument,
  type DriverInput,
  DriverRules,
  type Tracking,
} from '@mubinflow/contracts'
import { businessDay, localDate } from '@mubinflow/core'
import { deliveryOverTime, RIDER_KIT, riderWarnings, roadNotices } from '@mubinflow/uae-rules'
import type { Selectable } from 'kysely'
import { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { newToken } from '../../../platform/crypto.ts'
import { json } from '../../../platform/db.ts'
import type { DB } from '../../../platform/db-types.ts'
import type { DeliveryNews } from '../../../platform/delivery-news.ts'
import { conflict, forbidden, invalid, notFound } from '../../../platform/errors.ts'
import { protectFile } from '../../../platform/files.ts'
import { runsThisBranch } from '../../../platform/responsibility.ts'
import { vehiclePermitCheck } from '../../compliance/index.ts'
import { getBranch, listNames } from '../../identity/index.ts'
import { sendTrackingLink } from '../../inbox/index.ts'
import { type DeliveryOrder, deliveryOrders, handOverFood, stillCooking } from '../../ordering/index.ts'
import { cashRounding, takePayment, useDrawer } from '../../payments/index.ts'
import { dispatchBlock, documentState, middayBlocked } from '../domain/rules.ts'
import { jobOf, jobViews } from './couriers.ts'
import { addFloat, ownOrDispatched } from './driver-work.ts'
import { stableId } from './shared.ts'

type DriverRow = Selectable<DB['channels.driver']>
type DeliveryRow = Selectable<DB['channels.delivery']>

async function ownBranch(ctx: Ctx): Promise<void> {
  if (!(await runsThisBranch(ctx)))
    throw conflict('branch_elsewhere', 'This branch takes its orders on its own server')
}

const PROOF = 'channels.delivery_proof'
const ProofSetting = z.object({ required: z.boolean() })
const proofRequired = async (ctx: Ctx) =>
  (await ctx.setting(PROOF, ProofSetting, { required: false })).required

export async function saveDriverSettings(ctx: Ctx, input: { proofRequired: boolean }): Promise<void> {
  await ctx.saveSetting(PROOF, { required: input.proofRequired })
  await ctx.audit('channels.proof_set', { entity: 'branch', entityId: ctx.branch, details: input })
  await ctx.live('channels')
}

const today = async (ctx: Ctx) => businessDay(ctx.now, (await getBranch(ctx, ctx.branch)).closingHour)
const expiresOf = (row: DriverRow) => row.expires as Partial<Record<DriverDocument, string | null>>

async function driverViews(ctx: Ctx, rows: DriverRow[], deliveries: DeliveryRow[]): Promise<Driver[]> {
  const day = localDate(ctx.now)
  const { emirate } = await getBranch(ctx, ctx.branch)
  const { permitNeeded } = await driverRules(ctx)
  const unpermitted = await vehiclePermitCheck(ctx)
  const floats = await ctx.tx
    .selectFrom('channels.driverFloat')
    .select(['driverId', (eb) => eb.fn.sum<string>('amountFils').as('fils')])
    .where('branchId', '=', ctx.branch)
    .groupBy('driverId')
    .execute()
  const duty = await ctx.tx
    .selectFrom('channels.driverDuty')
    .select(['driverId', 'startedAt'])
    .where('branchId', '=', ctx.branch)
    .where('endedAt', 'is', null)
    .execute()
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    phone: row.phone,
    userId: row.userId,
    plate: row.plate,
    expires: expiresOf(row),
    active: row.active,
    ...documentState(expiresOf(row), day),
    blocked:
      dispatchBlock(expiresOf(row), day, permitNeeded) ?? (unpermitted(row.plate) ? 'vehicle_permit' : null),
    openDeliveries: deliveries.filter(
      (d) => d.driverId === row.id && (d.state === 'assigned' || d.state === 'out'),
    ).length,
    cashToHandInFils: deliveries
      .filter((d) => d.driverId === row.id && !d.cashHandedAt)
      .reduce((s, d) => s + d.cashFils, 0),
    floatFils: Number(floats.find((f) => f.driverId === row.id)?.fils ?? 0),
    payPerTripFils: row.payPerTripFils,
    payPerHourFils: row.payPerHourFils,
    onDutySince: duty.find((d) => d.driverId === row.id)?.startedAt ?? null,
    middayConsentOn: row.middayConsentOn,
    birthDate: row.birthDate,
    vehicle: row.vehicle as Driver['vehicle'],
    vehicleYear: row.vehicleYear,
    warnings: riderWarnings(
      {
        vehicle: row.vehicle,
        birthDate: row.birthDate,
        vehicleYear: row.vehicleYear,
        certified: (expiresOf(row).rider_certificate ?? '') >= day,
      },
      emirate,
      day,
    ),
    kitCheckDue:
      row.active && row.vehicle !== 'car' && day >= RIDER_KIT.validFrom && row.kitCheckedOn !== day,
  }))
}

const driversOf = (ctx: Ctx) =>
  ctx.tx
    .selectFrom('channels.driver')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .orderBy('name')
    .orderBy('id')
    .execute()

/** Deliveries that still matter: not finished, or with cash out, or of today. */
const deliveryRows = async (ctx: Ctx) => {
  const day = await today(ctx)
  return ctx.tx
    .selectFrom('channels.delivery')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where((eb) =>
      eb.or([
        eb('state', 'in', ['waiting', 'assigned', 'out']),
        eb.and([eb('cashFils', '>', 0), eb('cashHandedAt', 'is', null)]),
        eb('assignedAt', '>', new Date(Date.parse(day) - 86_400_000).toISOString()),
      ]),
    )
    .execute()
}

/** The address a guest can open: of the cloud, also when this server is in the venue. */
const trackingUrl = (site: string, token: string) => `${site}/track/${token}`

function toDelivery(
  order: DeliveryOrder,
  row: DeliveryRow | undefined,
  names: Map<string, string>,
  site: string,
  inCash: (fils: number) => number,
  courier: CourierJob | null,
): Delivery {
  const state = (row?.state ?? 'waiting') as DeliveryState
  return {
    orderId: order.id,
    orderNumber: order.number,
    state,
    driverId: row?.driverId ?? null,
    driverName: row?.driverId ? (names.get(row.driverId) ?? null) : null,
    customerName: order.customerName,
    phone: order.phone,
    address: order.address,
    toCollectFils: state === 'delivered' ? 0 : inCash(order.openFils),
    cashHeldFils: row && !row.cashHandedAt ? row.cashFils : 0,
    foodReady: order.ready,
    reason: state === 'failed' ? (row?.reason ?? null) : null,
    dueAt: order.dueAt,
    assignedAt: row?.assignedAt ?? null,
    outAt: row?.outAt ?? null,
    deliveredAt: row?.deliveredAt ?? null,
    trackingUrl: row ? trackingUrl(site, row.trackingToken) : null,
    courier,
    proofName: row?.proofName ?? null,
    proofFileId: row?.proofFileId ?? null,
  }
}

const driverOfUser = (drivers: DriverRow[], ctx: Ctx) =>
  ctx.actor.kind === 'user' ? (drivers.find((d) => d.userId === ctx.actor.id) ?? null) : null

export async function board(ctx: Ctx) {
  const drivers = await driversOf(ctx)
  const rows = await deliveryRows(ctx)
  const me = driverOfUser(drivers, ctx)
  // A driver sees their own only. Whoever dispatches sees all.
  const all = ctx.can('channels.dispatch')
  const day = await today(ctx)
  const open = await deliveryOrders(ctx, { businessDay: day })
  const older = rows.map((r) => r.orderId).filter((id) => !open.some((o) => o.id === id))
  const orders = [
    ...open,
    ...(older.length ? await deliveryOrders(ctx, { businessDay: day, ids: older }) : []),
  ]
  const byOrder = new Map(rows.map((r) => [r.orderId, r]))
  const names = new Map(drivers.map((d) => [d.id, d.name]))
  const site = ctx.services.guestUrl()
  const inCash = await cashRounding(ctx)
  const jobs = await jobViews(
    ctx,
    orders.map((o) => o.id),
  )
  const deliveries = orders
    .map((o) => toDelivery(o, byOrder.get(o.id), names, site, inCash, jobs.get(o.id) ?? null))
    // A paid order still waits for somebody while its food is here. Once it has left without a driver, it was
    // collected or served some other way.
    .filter((d) => {
      const order = open.find((o) => o.id === d.orderId)
      return byOrder.has(d.orderId) || order?.status === 'open' || order?.gone === false
    })
    .filter((d) => all || (me !== null && d.driverId === me.id))
  const lateness = await transitRule(ctx)
  const courierLateness = await transitRule(ctx, false)
  for (const d of deliveries) {
    if (!d.outAt) continue
    const until = d.deliveredAt ? Date.parse(d.deliveredAt) : d.state === 'out' ? ctx.now.getTime() : null
    if (until !== null) d.overTime = (d.courier ? courierLateness : lateness)(minutesBetween(d.outAt, until))
  }
  const views = await driverViews(ctx, drivers, rows)
  return {
    proofRequired: await proofRequired(ctx),
    roadNotices: roadNotices((await getBranch(ctx, ctx.branch)).emirate, localDate(ctx.now)),
    deliveries,
    drivers: all || ctx.can('channels.manage') ? views : views.filter((d) => d.id === me?.id),
    me: me?.id ?? null,
  }
}

const deliveryOf = async (ctx: Ctx, orderId: string) =>
  ctx.tx
    .selectFrom('channels.delivery')
    .selectAll()
    .where('orderId', '=', orderId)
    .where('branchId', '=', ctx.branch)
    .forUpdate()
    .executeTakeFirst()

async function orderOf(ctx: Ctx, orderId: string): Promise<DeliveryOrder> {
  const [order] = await deliveryOrders(ctx, { businessDay: await today(ctx), ids: [orderId] })
  if (!order) throw notFound('Order')
  return order
}

export const minutesBetween = (from: string, until: number) => Math.floor((until - Date.parse(from)) / 60_000)

/** Whether a delivery out for this many minutes breaks the rule in this branch. */
export async function transitRule(ctx: Ctx, ownBags = true): Promise<(minutes: number) => boolean> {
  const { emirate } = await getBranch(ctx, ctx.branch)
  // The venue's answer about bags that keep the temperature is about its own, not another company's.
  const controlled = ownBags ? ((await driverRules(ctx)).temperatureControlled ?? false) : false
  return (minutes) => deliveryOverTime(emirate, minutes, controlled)
}

/** Nobody is made to ride in the summer midday hours without having agreed to it. */
async function refuseMidday(ctx: Ctx, driverId: string, at: Date): Promise<void> {
  const driver = await ctx.tx
    .selectFrom('channels.driver')
    .select(['name', 'middayConsentOn'])
    .where('id', '=', driverId)
    .executeTakeFirst()
  const { middayBan } = await driverRules(ctx)
  if (driver && middayBlocked(at, driver.middayConsentOn, middayBan)) {
    throw invalid('driver_midday_ban', `${driver.name} has not agreed to ride at midday in summer`, {
      name: driver.name,
    })
  }
}

export async function assign(ctx: Ctx, orderId: string, driverId: string | null): Promise<void> {
  await ownBranch(ctx)
  await ctx.lock(`channels.delivery:${orderId}`)
  if (await jobOf(ctx, orderId)) throw conflict('with_courier', 'A courier has this order. Cancel them first')
  const order = await orderOf(ctx, orderId)
  const row = await deliveryOf(ctx, orderId)
  if (row && (row.state === 'delivered' || row.state === 'out')) {
    throw conflict('delivery_under_way', 'This order has already left')
  }
  if (driverId) {
    const driver = await ctx.tx
      .selectFrom('channels.driver')
      .selectAll()
      .where('id', '=', driverId)
      .where('branchId', '=', ctx.branch)
      .executeTakeFirst()
    if (!driver?.active) throw notFound('Driver')
    const { permitNeeded } = await driverRules(ctx)
    const blocked = dispatchBlock(expiresOf(driver), localDate(ctx.now), permitNeeded)
    if (blocked === 'licence') {
      throw invalid('driver_licence_expired', `The driving licence of ${driver.name} has run out`, {
        name: driver.name,
      })
    }
    if (blocked === 'registration') {
      // Without it the vehicle is not allowed on the road.
      throw invalid('driver_registration_expired', `The vehicle registration of ${driver.name} has run out`, {
        name: driver.name,
      })
    }
    if (blocked) {
      throw invalid(`driver_${blocked}`, `${driver.name} has no rider permit that is in date`, {
        name: driver.name,
      })
    }
    if ((await vehiclePermitCheck(ctx))(driver.plate)) {
      throw invalid('driver_vehicle_permit', `The vehicle of ${driver.name} has no food transport permit`, {
        name: driver.name,
      })
    }
  }
  // Asked for the time the food is wanted as well: an order taken at noon is still on the road at one.
  if (driverId) {
    const due = order.dueAt ? new Date(Math.max(Date.parse(order.dueAt), ctx.now.getTime())) : ctx.now
    await refuseMidday(ctx, driverId, due)
  }
  const values = {
    driverId,
    state: driverId ? ('assigned' as const) : ('waiting' as const),
    assignedAt: driverId ? ctx.now.toISOString() : null,
    address: order.address,
    customerName: order.customerName,
    phone: order.phone,
    reason: null,
  }
  if (row) await ctx.tx.updateTable('channels.delivery').set(values).where('id', '=', row.id).execute()
  else {
    await ctx.tx
      .insertInto('channels.delivery')
      .values({
        ...values,
        id: await stableId(ctx, 'delivery', orderId),
        companyId: ctx.companyId,
        branchId: ctx.branch,
        orderId,
        orderNumber: order.number,
        trackingToken: newToken(),
      })
      .execute()
  }
  if (driverId) {
    const driver = await ctx.tx
      .selectFrom('channels.driver')
      .select('userId')
      .where('id', '=', driverId)
      .executeTakeFirst()
    if (driver?.userId) {
      await ctx.notify({
        kind: 'channels.delivery_given',
        userId: driver.userId,
        params: { number: order.number },
        link: '/drivers',
        dedupeKey: `channels.given:${orderId}:${driverId}:${ctx.now.toISOString()}`,
      })
    }
  }
  await ctx.audit('channels.assigned', {
    entity: 'order',
    entityId: orderId,
    details: { number: order.number },
  })
  await ctx.live('channels')
}

export async function setState(
  ctx: Ctx,
  orderId: string,
  state: 'out' | 'delivered' | 'failed',
  reason: string | null,
  proof: { name?: string | null | undefined; fileId?: string | null | undefined } = {},
  anyway = false,
): Promise<void> {
  await ownBranch(ctx)
  await ctx.lock(`channels.delivery:${orderId}`)
  if (await jobOf(ctx, orderId)) throw conflict('with_courier', 'A courier has this order. Cancel them first')
  const row = await deliveryOf(ctx, orderId)
  if (!row?.driverId) throw invalid('delivery_no_driver', 'Give the order to a driver first')
  const me = driverOfUser(await driversOf(ctx), ctx)
  if (!ctx.can('channels.dispatch') && me?.id !== row.driverId) throw forbidden('channels.dispatch')
  if (row.state === state) return
  const from: Record<string, string[]> = {
    out: ['assigned', 'failed'],
    delivered: ['assigned', 'out'],
    failed: ['assigned', 'out'],
  }
  if (!from[state]?.includes(row.state))
    throw conflict('delivery_state', 'This delivery is no longer at that step')
  if (state === 'failed' && !reason) throw invalid('delivery_reason', 'Say why it could not be delivered')
  if (state === 'delivered' && !proof.name && !proof.fileId && (await proofRequired(ctx))) {
    throw invalid('delivery_proof', 'Write who took it, or take a picture')
  }
  // Only whoever dispatches sees the picture: it shows a guest's door.
  if (proof.fileId) await protectFile(ctx, proof.fileId, 'channels.dispatch')
  if (state === 'out') await refuseMidday(ctx, row.driverId, ctx.now)
  // Food that the kitchen still has leaves only when somebody says so on purpose. Once out, nothing more is asked.
  const cooking = state === 'failed' || row.state === 'out' ? [] : await stillCooking(ctx, orderId)
  if (cooking.length > 0 && !anyway) {
    const dishes = cooking.join(', ')
    throw conflict('food_not_ready', `The kitchen has not finished: ${dishes}`, { dishes })
  }
  const now = ctx.now.toISOString()
  const order = await orderOf(ctx, orderId)
  await ctx.tx
    .updateTable('channels.delivery')
    .set({
      state,
      reason,
      outAt: state === 'out' ? now : row.outAt,
      deliveredAt: state === 'delivered' ? now : null,
      proofName: state === 'delivered' ? proof.name || null : null,
      proofFileId: state === 'delivered' ? (proof.fileId ?? null) : null,
      // What is still open at the door is what the driver collects, to the coin like at the till.
      cashFils: state === 'delivered' ? (await cashRounding(ctx))(order.openFils) : 0,
    })
    .where('id', '=', row.id)
    .execute()
  if (state === 'out') {
    await handOverFood(ctx, orderId)
    // A delivery app speaks to its own guests, and their numbers are the app's.
    if (order.phone && order.channel !== 'aggregator') {
      await sendTrackingLink(ctx, {
        phone: order.phone,
        name: order.customerName,
        guestId: order.guestId,
        link: trackingUrl(ctx.services.guestUrl(), row.trackingToken),
        key: row.id,
      })
    }
  }
  // The tickets stay as the kitchen left them: nothing is called cooked that nobody cooked. It is told instead.
  if (cooking.length > 0) {
    await ctx.notify({
      kind: 'channels.left_before_ready',
      severity: 'warning',
      permission: 'ordering.run_kitchen',
      params: { number: row.orderNumber },
      link: '/pos/kitchen',
      dedupeKey: `channels.early:${orderId}:${now}`,
    })
  }
  // The food was out from the moment it left until it was handed over or brought back.
  if (state !== 'out' && row.outAt) {
    const minutes = minutesBetween(row.outAt, ctx.now.getTime())
    if ((await transitRule(ctx))(minutes)) {
      const driver = await ctx.tx
        .selectFrom('channels.driver')
        .select('name')
        .where('id', '=', row.driverId)
        .executeTakeFirst()
      await ctx.emit('channels.delivery_overtime', {
        deliveryId: row.id,
        orderNumber: row.orderNumber,
        minutes,
        driverName: driver?.name ?? '',
      })
    }
  }
  if (state === 'failed') {
    await ctx.notify({
      kind: 'channels.delivery_failed',
      severity: 'warning',
      permission: 'channels.dispatch',
      params: { number: row.orderNumber },
      link: '/drivers',
      dedupeKey: `channels.failed:${orderId}:${now}`,
    })
  }
  await ctx.audit(`channels.delivery_${state}`, {
    entity: 'order',
    entityId: orderId,
    details: { number: row.orderNumber, reason },
  })
  await ctx.live('channels')
}

/** Several orders at once: they leave in the same instant, and count as one trip. */
export async function leave(ctx: Ctx, driverId: string, orderIds: string[], anyway = false): Promise<void> {
  await ownOrDispatched(ctx, driverId)
  for (const orderId of [...new Set(orderIds)].sort()) {
    const row = await deliveryOf(ctx, orderId)
    if (row?.driverId !== driverId)
      throw conflict('delivery_state', 'This delivery is no longer at that step')
    await setState(ctx, orderId, 'out', null, {}, anyway)
  }
}

export async function handInCash(
  ctx: Ctx,
  driverId: string,
  body: { countedFils: number; orderIds: string[] },
): Promise<{ expectedFils: number; differenceFils: number }> {
  await ownBranch(ctx)
  await ctx.lock(`channels.cash:${driverId}`)
  const driver = await ctx.tx
    .selectFrom('channels.driver')
    .select('name')
    .where('id', '=', driverId)
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()
  if (!driver) throw notFound('Driver')
  const rows = await ctx.tx
    .selectFrom('channels.delivery')
    .selectAll()
    .where('driverId', '=', driverId)
    .where('orderId', 'in', body.orderIds)
    .where('state', '=', 'delivered')
    .where('cashHandedAt', 'is', null)
    .where('cashFils', '>', 0)
    .forUpdate()
    .execute()
  // The list on the screen and what is still held must be the same, or somebody else took some of it meanwhile.
  if (rows.length !== new Set(body.orderIds).size) {
    throw conflict('driver_cash_changed', 'The cash of this driver has changed. Look again')
  }
  const float = await ctx.tx
    .selectFrom('channels.driverFloat')
    .select((eb) => eb.fn.sum<string>('amountFils').as('fils'))
    .where('driverId', '=', driverId)
    .executeTakeFirst()
  const carried = Number(float?.fils ?? 0)
  if (rows.length === 0 && carried === 0) {
    throw conflict('driver_cash_changed', 'The cash of this driver has changed. Look again')
  }
  const expected = rows.reduce((s, r) => s + r.cashFils, 0) + carried
  const day = await today(ctx)
  for (const row of rows) {
    const [order] = await deliveryOrders(ctx, { businessDay: day, ids: [row.orderId] })
    // Somebody may already have taken it at the till.
    if (!order?.checkId || order.openFils <= 0) continue
    // Into the shift of the person counting it in, so that their drawer count includes it.
    await takePayment(ctx, order.checkId, {
      paymentId: await stableId(ctx, 'driver-cash', row.id),
      method: 'cash',
      amountFils: Math.min(order.openFils, row.cashFils),
      tipFils: 0,
    })
  }
  // The change goes back into the same drawer.
  if (carried > 0) {
    await useDrawer(ctx, { kind: 'pay_in', amountFils: carried, reason: `Float back from ${driver.name}` })
    await addFloat(ctx, driverId, -carried)
  }
  if (rows.length)
    await ctx.tx
      .updateTable('channels.delivery')
      .set({ cashHandedAt: ctx.now.toISOString() })
      .where(
        'id',
        'in',
        rows.map((r) => r.id),
      )
      .execute()
  const difference = body.countedFils - expected
  await ctx.tx
    .insertInto('channels.cashHanded')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      driverId,
      expectedFils: expected,
      countedFils: body.countedFils,
      orderIds: rows.map((r) => r.orderId),
      takenBy: ctx.actor.kind === 'user' ? ctx.actor.id : null,
      takenAt: ctx.now.toISOString(),
    })
    .execute()
  await ctx.audit('channels.cash_handed', {
    entity: 'driver',
    entityId: driverId,
    details: { name: driver.name, expectedFils: expected, countedFils: body.countedFils },
  })
  if (difference !== 0) {
    await ctx.notify({
      kind: 'channels.cash_differs',
      severity: 'warning',
      permission: 'channels.manage',
      params: { name: driver.name },
      link: '/drivers',
      dedupeKey: `channels.cash:${driverId}:${ctx.now.toISOString()}`,
    })
  }
  await ctx.live('channels')
  return { expectedFils: expected, differenceFils: difference }
}

export async function saveDriver(ctx: Ctx, id: string, input: z.output<typeof DriverInput>): Promise<void> {
  const existing = await ctx.tx
    .selectFrom('channels.driver')
    .select('branchId')
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst()
  if (existing && existing.branchId !== ctx.branch) throw notFound('Driver')
  if (input.userId) {
    if (!(await listNames(ctx)).some((p) => p.id === input.userId)) throw notFound('Person')
  }
  const values = {
    name: input.name,
    phone: input.phone || null,
    userId: input.userId ?? null,
    birthDate: input.birthDate ?? null,
    vehicle: input.vehicle,
    vehicleYear: input.vehicleYear ?? null,
    plate: input.plate || null,
    expires: json(input.expires),
    active: input.active,
    payPerTripFils: input.payPerTripFils,
    payPerHourFils: input.payPerHourFils,
    // Left out keeps what was agreed.
    ...(input.middayConsentOn === undefined ? {} : { middayConsentOn: input.middayConsentOn }),
  }
  if (existing) await ctx.tx.updateTable('channels.driver').set(values).where('id', '=', id).execute()
  else {
    await ctx.tx
      .insertInto('channels.driver')
      .values({ ...values, id, companyId: ctx.companyId, branchId: ctx.branch })
      .execute()
  }
  await ctx.audit('channels.driver_saved', { entity: 'driver', entityId: id, details: { name: input.name } })
  await ctx.live('channels')
}

const RULES = 'channels.driver_rules'

export const driverRules = (ctx: Ctx): Promise<DriverRules> =>
  ctx.setting(RULES, DriverRules, { permitNeeded: true, middayBan: true })

export async function saveDriverRules(ctx: Ctx, rules: DriverRules): Promise<void> {
  await ctx.saveSetting(RULES, rules)
  await ctx.audit('channels.driver_rules_saved', { details: rules })
  await ctx.live('channels')
}

export async function kitCheck(ctx: Ctx, id: string): Promise<void> {
  const row = await ctx.tx
    .updateTable('channels.driver')
    .set({ kitCheckedOn: localDate(ctx.now) })
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .returning('name')
    .executeTakeFirst()
  if (!row) throw notFound('Driver')
  await ctx.audit('channels.rider_kit_checked', {
    entity: 'driver',
    entityId: id,
    details: { name: row.name },
  })
  await ctx.live('channels')
}

export async function driverUsers(ctx: Ctx): Promise<{ id: string; name: string }[]> {
  return (await listNames(ctx)).filter((p) => p.active).map(({ id, name }) => ({ id, name }))
}

/** Whose delivery each order is: the driver's sign-in, or nobody's when a courier company carried it. */
export async function ridersOfOrders(
  ctx: Ctx,
  orderIds: readonly string[],
): Promise<Map<string, { userId: string | null }>> {
  if (orderIds.length === 0) return new Map()
  const rows = await ctx.tx
    .selectFrom('channels.delivery as d')
    .leftJoin('channels.driver as r', 'r.id', 'd.driverId')
    .select(['d.orderId', 'r.userId'])
    .where('d.orderId', 'in', orderIds)
    .where('d.state', 'in', ['assigned', 'out', 'delivered'])
    .execute()
  return new Map(rows.map((r) => [r.orderId, { userId: r.userId }]))
}

/** Once a day: papers of drivers that ran out or soon will. */
export async function checkDocuments(ctx: Ctx): Promise<void> {
  const rows = await ctx.tx.selectFrom('channels.driver').selectAll().where('active', '=', true).execute()
  const day = localDate(ctx.now)
  for (const row of rows) {
    const { expired, expiringSoon } = documentState(expiresOf(row), day)
    for (const [kind, documents] of [
      ['expired', expired],
      ['expiring', expiringSoon],
    ] as const) {
      for (const document of documents) {
        await ctx.notify({
          kind: `channels.${document}_${kind}`,
          severity: kind === 'expired' ? 'critical' : 'warning',
          branchId: row.branchId,
          permission: 'channels.manage',
          params: { name: row.name, date: expiresOf(row)[document] ?? '' },
          link: '/drivers',
          dedupeKey: `channels.doc:${row.id}:${document}:${expiresOf(row)[document]}:${kind}`,
        })
      }
    }
  }
}

export async function tracking(ctx: Ctx, token: string): Promise<Tracking> {
  const row = await ctx.tx
    .selectFrom('channels.delivery')
    .selectAll()
    .where('trackingToken', '=', token)
    .executeTakeFirst()
  if (!row) throw notFound('Delivery')
  const branch = await getBranch(ctx, row.branchId)
  const driver = row.driverId
    ? await ctx.tx
        .selectFrom('channels.driver')
        .select(['name', 'phone'])
        .where('id', '=', row.driverId)
        .executeTakeFirst()
    : undefined
  const under = row.state === 'assigned' || row.state === 'out'
  const courier = (await jobViews(ctx, [row.orderId])).get(row.orderId)
  return {
    restaurant: branch.name,
    orderNumber: row.orderNumber,
    state: row.state as DeliveryState,
    driverName: under ? (driver?.name.split(' ')[0] ?? courier?.riderName ?? null) : null,
    driverPhone: row.state === 'out' ? (driver?.phone ?? courier?.riderPhone ?? null) : null,
    outAt: row.outAt,
    deliveredAt: row.deliveredAt,
  }
}

/** For the guest's own page: gone, arrived or failed. Nothing of who or why. */
export async function deliveryOfOrder(ctx: Ctx, orderId: string): Promise<DeliveryNews> {
  const row = await ctx.tx
    .selectFrom('channels.delivery')
    .select('state')
    .where('orderId', '=', orderId)
    .executeTakeFirst()
  return row && (row.state === 'out' || row.state === 'delivered' || row.state === 'failed')
    ? row.state
    : null
}
