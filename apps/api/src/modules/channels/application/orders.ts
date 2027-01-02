/**
 * App orders. What an app sends is only added (`channels.inbound`); what became of it (`channels.app_order`) is written
 * by the one server in charge of the branch, under a lock on the order's number. So the same order that arrives twice,
 * late, out of order or typed in by hand is cooked once and booked once.
 */
import type {
  AppOrder,
  AppOrderLine,
  AppOrderProblem,
  AppOrderState,
  CreditNoteDocument,
  TypedOrderInput,
} from '@mubinflow/contracts'
import { addDays, businessDay, mentionsAllergy } from '@mubinflow/core'
import { sql } from 'kysely'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { AppError, conflict, invalid, notFound } from '../../../platform/errors.ts'
import { runsThisBranch } from '../../../platform/responsibility.ts'
import { getBranch } from '../../identity/index.ts'
import {
  applyPayment,
  cancelOrder,
  dropAppOrder,
  handOverFood,
  orderProgress,
  orderView,
  placeAppOrder,
} from '../../ordering/index.ts'
import { getInvoice, issueCreditNote } from '../../tax/index.ts'
import { mayAutoAccept, orderCode } from '../domain/rules.ts'
import type { AppMessage, AppOrderMessage } from '../infrastructure/apps.ts'
import { type BuiltMenu, buildMenu, lineFor, onApp } from './menu.ts'
import { queueReply } from './replies.ts'
import { type Account, type AppOrderRow, account, cutOff, stableId, toAccount } from './shared.ts'

type Stored = AppOrderLine & { optionIds: string[] }

const COOKING: AppOrderState[] = ['accepted']
const linesOf = (row: AppOrderRow) => row.lines as Stored[]

// Reading

export function toView(row: AppOrderRow, app: Account): AppOrder {
  return {
    id: row.id,
    appId: row.appId,
    app: app.app,
    appName: app.name,
    ref: row.ref,
    code: row.code,
    source: row.source as AppOrder['source'],
    state: row.state as AppOrderState,
    orderId: row.orderId,
    orderNumber: row.orderNumber,
    totalFils: row.totalFils,
    discountFils: row.discountFils,
    customerName: row.customerName,
    phone: row.phone,
    address: row.address,
    note: row.note,
    ownDelivery: row.ownDelivery,
    lines: linesOf(row).map(({ optionIds: _ids, ...line }) => line),
    problems: row.problems as AppOrderProblem[],
    reason: row.reason,
    placedAt: row.placedAt,
    businessDay: row.businessDay,
    invoiced: row.invoiceId !== null,
  }
}

const find = (ctx: Ctx, id: string) =>
  ctx.tx.selectFrom('channels.appOrder').selectAll().where('id', '=', id).executeTakeFirst()

/** An order of this branch, held until the transaction ends. */
async function lockOrder(ctx: Ctx, id: string): Promise<{ row: AppOrderRow; app: Account }> {
  if (!(await runsThisBranch(ctx)))
    throw conflict('branch_elsewhere', 'This branch takes its orders on its own server')
  const first = await find(ctx, id)
  if (!first || first.branchId !== ctx.branch) throw notFound('Order')
  await lockCode(ctx, first.appId, first.code)
  const row = await find(ctx, id)
  if (!row) throw notFound('Order')
  return { row, app: await account(ctx, row.appId) }
}

const lockCode = (ctx: Ctx, appId: string, code: string) => ctx.lock(`channels.code:${appId}:${code}`)

async function change(ctx: Ctx, id: string, values: Record<string, unknown>): Promise<AppOrderRow> {
  return ctx.tx
    .updateTable('channels.appOrder')
    .set(values)
    .where('id', '=', id)
    .returningAll()
    .executeTakeFirstOrThrow()
}

export async function viewOf(ctx: Ctx, id: string): Promise<{ order: AppOrder }> {
  const row = await find(ctx, id)
  if (!row) throw notFound('Order')
  return { order: toView(row, await account(ctx, row.appId)) }
}

const touched = (ctx: Ctx) => ctx.live('channels')

// What an app sent

/**
 * Writes down one message of an app, once. On the server in charge of the branch it is acted on at once; the cloud
 * leaves it for the venue's server, which gets it by sync.
 */
export async function takeIn(ctx: Ctx, app: Account, message: AppMessage): Promise<void> {
  const here = ctx.inBranch(app.branchId)
  await here.lock(`channels.ref:${app.id}:${message.ref}`)
  const added = await addInbound(here, app, message.ref, message.type, message)
  if (!added) return
  if (await runsThisBranch(here)) {
    await process(here, app.id, message.ref)
  } else if (message.type === 'order' && (await cutOff(here))) {
    await turnAway(here, app, message)
  }
  await touched(here)
}

async function addInbound(
  ctx: Ctx,
  app: Account,
  ref: string,
  kind: 'order' | 'cancel' | 'picked_up' | 'refused',
  content: unknown,
): Promise<boolean> {
  const row = await ctx.tx
    .insertInto('channels.inbound')
    .values({
      id: await stableId(ctx, 'inbound', app.id, ref, kind),
      companyId: ctx.companyId,
      branchId: app.branchId,
      appId: app.id,
      ref,
      kind,
      content: json(content),
      receivedAt: ctx.now.toISOString(),
    })
    .onConflict((c) => c.doNothing())
    .returning('id')
    .executeTakeFirst()
  return row !== undefined
}

/** The branch's computer cannot be reached when an order comes in. Nothing is left to chance: the app is told. */
async function turnAway(ctx: Ctx, app: Account, message: AppOrderMessage): Promise<void> {
  const refuse = app.rules.whenCutOff === 'refuse'
  if (refuse) {
    // The venue reads this when it is back, and knows not to cook it.
    await addInbound(ctx, app, message.ref, 'refused', { code: message.code })
    await queueReply(ctx, app, 'reject', message.ref, { reason: 'closed' }, message.ref)
  }
  await ctx.notify({
    kind: refuse ? 'channels.refused_cut_off' : 'channels.unreached',
    severity: 'critical',
    permission: 'channels.work_orders',
    params: { app: app.name, code: message.code },
    link: '/delivery-apps',
    dedupeKey: `channels.cut_off:${app.id}:${message.ref}`,
  })
}

interface Parsed {
  lines: Stored[]
  problems: AppOrderProblem[]
}

/** Finds our dish behind every line the app sent, and notes what does not fit. */
async function readLines(ctx: Ctx, app: Account, message: AppOrderMessage): Promise<Parsed> {
  const menu = await buildMenu(ctx, app)
  const matches = new Map(
    (
      await ctx.tx
        .selectFrom('channels.itemMatch')
        .select(['externalId', 'menuItemId'])
        .where('appId', '=', app.id)
        .where('menuItemId', 'is not', null)
        .execute()
    ).map((m) => [m.externalId, m.menuItemId as string]),
  )
  const known = new Set(menu.items.map((i) => i.menuItemId))
  const problems = new Set<AppOrderProblem>()
  const lines: Stored[] = []
  for (const line of message.lines) {
    const external = line.sku || line.name
    const menuItemId = known.has(external) ? external : (matches.get(external) ?? null)
    const item = menu.items.find((i) => i.menuItemId === menuItemId)
    const optionIds: string[] = []
    for (const option of line.options) {
      const mapped = matches.get(option.sku) ?? option.sku
      if (item?.options.some((o) => o.optionId === mapped)) optionIds.push(mapped)
    }
    const unit = line.unitFils + line.options.reduce((s, o) => s + o.priceFils * o.qty, 0)
    if (!item) {
      problems.add('unknown_item')
      await noteUnmatched(ctx, app, external, line.name)
    } else {
      const ours = lineFor(menu, item.menuItemId, optionIds)
      if (ours && ours.unitFils !== unit) problems.add('price_differs')
      // A choice the app offers and we do not know would reach the kitchen as if it was not asked for.
      if (optionIds.length < line.options.length) problems.add('unknown_item')
    }
    lines.push({
      sku: external,
      name: line.name,
      qty: line.qty,
      unitFils: line.unitFils,
      options: line.options,
      note: line.note ?? null,
      menuItemId: item?.menuItemId ?? null,
      optionIds,
    })
  }
  const sum = lines.reduce(
    (s, l) => s + l.qty * (l.unitFils + l.options.reduce((o, x) => o + x.qty * x.priceFils, 0)),
    0,
  )
  if (sum - message.discountFils !== message.totalFils) problems.add('total_differs')
  const notes = [message.note, ...lines.map((l) => l.note)]
  if (notes.some((note) => note && mentionsAllergy(note))) problems.add('allergy')
  if (message.ownDelivery && !message.address?.trim()) problems.add('no_address')
  return { lines, problems: [...problems] }
}

async function noteUnmatched(ctx: Ctx, app: Account, externalId: string, name: string): Promise<void> {
  await ctx.tx
    .insertInto('channels.itemMatch')
    .values({
      id: await stableId(ctx, 'match', app.id, externalId),
      companyId: ctx.companyId,
      branchId: app.branchId,
      appId: app.id,
      externalId,
      externalName: name,
    })
    .onConflict((c) => c.doNothing())
    .execute()
}

const HAND_WINDOW_MS = 24 * 3600_000

/** The order with this number on this app that was taken lately. */
const lately = (ctx: Ctx, appId: string, code: string) =>
  ctx.tx
    .selectFrom('channels.appOrder')
    .selectAll()
    .where('appId', '=', appId)
    .where((eb) => eb.or([eb('code', '=', code), eb('ref', '=', code)]))
    .where('placedAt', '>', new Date(ctx.now.getTime() - HAND_WINDOW_MS).toISOString())
    .orderBy('placedAt', 'desc')

/** Makes of the messages about one order what they mean together, whatever order they arrived in. */
export async function process(ctx: Ctx, appId: string, ref: string): Promise<void> {
  const messages = await ctx.tx
    .selectFrom('channels.inbound')
    .select(['kind', 'content'])
    .where('appId', '=', appId)
    .where('ref', '=', ref)
    .execute()
  const first = messages.find((m) => m.kind === 'order')
  // A cancellation that overtook its order waits for it.
  if (!first) return
  const message = first.content as AppOrderMessage
  const app = await account(ctx, appId)
  const code = orderCode(message.code)
  await lockCode(ctx, appId, code)
  const id = await stableId(ctx, 'order', appId, ref)
  let row = await find(ctx, id)
  // Typed in while it was on its way: the same order, already in the kitchen.
  if (!row) {
    row = await lately(ctx, appId, code).where('source', '=', 'hand').executeTakeFirst()
    if (!row) row = await lately(ctx, appId, orderCode(ref)).where('source', '=', 'hand').executeTakeFirst()
  }
  const cancelled = messages.some((m) => m.kind === 'cancel')
  const refused = messages.some((m) => m.kind === 'refused')
  const isNew = !row
  row ??= await create(ctx, app, id, message, { cancelled, refused })
  if (cancelled) await cancelByApp(ctx, app, row.id)
  else if (messages.some((m) => m.kind === 'picked_up')) await finish(ctx, app, row.id, 'handed_over')
  else if (isNew && row.state === 'waiting') await arrived(ctx, app, row)
  await touched(ctx)
}

async function create(
  ctx: Ctx,
  app: Account,
  id: string,
  message: AppOrderMessage,
  sent: { cancelled: boolean; refused: boolean },
): Promise<AppOrderRow> {
  const { lines, problems } = await readLines(ctx, app, message)
  const age = ctx.now.getTime() - Date.parse(message.placedAt)
  if (age > app.rules.lateAfterMinutes * 60_000) problems.push('came_late')
  const branch = await getBranch(ctx, ctx.branch)
  return ctx.tx
    .insertInto('channels.appOrder')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      appId: app.id,
      ref: message.ref,
      code: orderCode(message.code),
      source: 'app',
      state: sent.refused ? 'rejected' : sent.cancelled ? 'cancelled' : 'waiting',
      reason: sent.refused ? 'cut_off' : null,
      paymentId: await stableId(ctx, 'payment', id),
      totalFils: message.totalFils,
      discountFils: message.discountFils,
      lines: json(lines),
      customerName: message.customerName ?? null,
      phone: message.phone ?? null,
      address: message.address ?? null,
      note: message.note ?? null,
      ownDelivery: message.ownDelivery,
      problems,
      placedAt: message.placedAt,
      businessDay: businessDay(ctx.now, branch.closingHour),
    })
    .returningAll()
    .executeTakeFirstOrThrow()
}

async function storeState(ctx: Ctx, appId: string) {
  const row = await ctx.tx
    .selectFrom('channels.store')
    .select(['state', 'busyMinutes'])
    .where('appId', '=', appId)
    .executeTakeFirst()
  return {
    state: (row?.state ?? 'open') as 'open' | 'busy' | 'closed',
    busyMinutes: row?.busyMinutes ?? null,
  }
}

/** A new order: straight to the kitchen when the rules allow it, otherwise somebody is called. */
async function arrived(ctx: Ctx, app: Account, row: AppOrderRow): Promise<void> {
  const { count } = await ctx.tx
    .selectFrom('channels.appOrder')
    .select((eb) => eb.fn.countAll<number>().as('count'))
    .where('branchId', '=', ctx.branch)
    .where('state', 'in', COOKING)
    .executeTakeFirstOrThrow()
  const auto = mayAutoAccept(
    app.rules,
    {
      totalFils: row.totalFils,
      note: [row.note, ...linesOf(row).map((l) => l.note)].filter(Boolean).join(' ') || null,
      problems: row.problems as AppOrderProblem[],
    },
    { cooking: Number(count), storeOpen: (await storeState(ctx, app.id)).state !== 'closed' },
  )
  if (auto && (await tryAccept(ctx, app, row))) return
  await ctx.notify({
    kind: 'channels.order_new',
    severity: 'warning',
    permission: 'channels.work_orders',
    params: { app: app.name, code: row.code },
    link: '/delivery-apps',
    dedupeKey: `channels.order_new:${row.id}`,
  })
}

/** Accepting by itself must not lose the order when the dish turns out to be sold out. */
async function tryAccept(ctx: Ctx, app: Account, row: AppOrderRow): Promise<boolean> {
  await sql`savepoint app_accept`.execute(ctx.tx)
  try {
    await sendToKitchen(ctx, app, row)
    await sql`release savepoint app_accept`.execute(ctx.tx)
    return true
  } catch (error) {
    if (!(error instanceof AppError)) throw error
    await sql`rollback to savepoint app_accept`.execute(ctx.tx)
    await change(ctx, row.id, { problems: [...new Set([...row.problems, 'cannot_cook'])] })
    return false
  }
}

// What staff do

/** Places the order in ordering, as the app priced it. */
async function sendToKitchen(ctx: Ctx, app: Account, row: AppOrderRow): Promise<AppOrderRow> {
  const menu = await buildMenu(ctx, app)
  const lines = linesOf(row).map((line) => {
    const built = line.menuItemId ? lineFor(menu, line.menuItemId, line.optionIds) : null
    if (!built)
      throw conflict('app_unknown_item', `Say which dish "${line.name}" is first`, { name: line.name })
    return {
      ...built.request,
      qty: line.qty * 1_000,
      note: line.note,
      unitPriceFils: line.unitFils + line.options.reduce((s, o) => s + o.priceFils * o.qty, 0),
    }
  })
  const placed = await placeAppOrder(ctx, {
    appName: app.name,
    lines,
    discountFils: row.discountFils,
    customerName: row.customerName ?? `${app.name} ${row.code}`,
    phone: row.phone,
    address: row.ownDelivery ? row.address : null,
    note: [`${app.name} ${row.code}`, row.note].filter(Boolean).join(' · ').slice(0, 500),
  })
  const sold = lines.map((l, i) => ({
    lineId: ctx.newId(),
    menuItemId: l.menuItemId,
    qty: l.qty,
    options: linesOf(row)[i]?.optionIds.map((optionId) => ({ optionId, qty: 1 })) ?? [],
  }))
  const updated = await change(ctx, row.id, {
    state: 'accepted',
    acceptedAt: ctx.now.toISOString(),
    orderId: placed.orderId,
    orderNumber: placed.orderNumber,
    checkId: placed.checkId,
    sold: json(sold),
  })
  if (row.source === 'app') {
    await queueReply(ctx, app, 'accept', row.id, { orderNumber: placed.orderNumber }, row.ref)
  }
  await ctx.audit('channels.accepted', {
    entity: 'app_order',
    entityId: row.id,
    details: { app: app.name, code: row.code, number: placed.orderNumber },
  })
  return updated
}

export async function accept(
  ctx: Ctx,
  id: string,
  said: { allergyRead?: boolean; address?: string | undefined } = {},
): Promise<{ order: AppOrder }> {
  const locked = await lockOrder(ctx, id)
  const { app } = locked
  let { row } = locked
  if (row.state !== 'waiting') throw conflict('app_order_answered', 'Somebody already answered this order')
  if ((row.problems as AppOrderProblem[]).includes('allergy')) {
    if (!said.allergyRead) throw conflict('allergy_unread', 'Read what is said about an allergy first')
    await ctx.audit('channels.allergy_read', {
      entity: 'app_order',
      entityId: id,
      details: { code: row.code },
    })
  }
  // Without an address no driver is ever offered it.
  if (row.ownDelivery && !row.address?.trim()) {
    if (!said.address) throw conflict('address_needed', 'Type the address from the app first')
    row = await change(ctx, id, {
      address: said.address,
      problems: row.problems.filter((p) => p !== 'no_address'),
    })
  }
  return { order: toView(await sendToKitchen(ctx, app, row), app) }
}

export async function reject(ctx: Ctx, id: string, reason: string): Promise<{ order: AppOrder }> {
  const { row, app } = await lockOrder(ctx, id)
  if (row.state !== 'waiting') throw conflict('app_order_answered', 'Somebody already answered this order')
  const updated = await change(ctx, id, { state: 'rejected', reason, closedAt: ctx.now.toISOString() })
  await queueReply(ctx, app, 'reject', id, { reason }, row.ref)
  await ctx.audit('channels.rejected', {
    entity: 'app_order',
    entityId: id,
    details: { app: app.name, code: row.code, reason },
  })
  await touched(ctx)
  return { order: toView(updated, app) }
}

/**
 * The food is ready or gone. The app is told, and the sale gets its tax invoice: paid by the app, which owes it until
 * its payout.
 */
export async function finish(ctx: Ctx, app: Account, id: string, to: 'ready' | 'handed_over'): Promise<void> {
  const row = await find(ctx, id)
  if (!row?.orderId || (row.state !== 'accepted' && !(row.state === 'ready' && to === 'handed_over'))) return
  const paid = await invoice(ctx, app, row)
  await change(ctx, id, {
    ...paid,
    state: to,
    readyAt: row.readyAt ?? ctx.now.toISOString(),
    closedAt: to === 'handed_over' ? ctx.now.toISOString() : null,
  })
  if (row.state === 'accepted' && row.source === 'app') await queueReply(ctx, app, 'ready', id, {}, row.ref)
  if (to === 'handed_over') await handOverFood(ctx, row.orderId)
  await touched(ctx)
}

async function invoice(ctx: Ctx, app: Account, row: AppOrderRow): Promise<Record<string, unknown>> {
  if (row.invoiceId || !row.orderId) return {}
  const order = await orderView(ctx, row.orderId)
  let paid: Record<string, unknown> = {}
  const open = order.checks.filter((c) => c.status === 'open' && c.openFils > 0)
  for (const [i, check] of open.entries()) {
    const result = await applyPayment(
      ctx,
      check.id,
      {
        paymentId: i === 0 ? row.paymentId : await stableId(ctx, 'payment', row.id, String(i)),
        method: 'aggregator',
        amountFils: check.openFils,
        tipFils: 0,
      },
      // The contract says the app sells to the guest, so our sale is to the app.
      app.vatSeller === 'app' && app.appCompany ? { buyer: app.appCompany } : {},
    )
    if (result.invoice) {
      await ctx.emit('channels.app_sale', {
        paymentId: i === 0 ? row.paymentId : await stableId(ctx, 'payment', row.id, String(i)),
        appName: app.name,
        amountFils: check.openFils,
        invoiceNumber: result.invoice.number,
        businessDay: result.invoice.businessDay,
      })
      paid = {
        invoiceId: result.invoice.id,
        totalFils: result.invoice.totals.totalFils,
        netFils: result.invoice.totals.netFils,
        vatFils: result.invoice.totals.vatFils,
      }
    }
  }
  return paid
}

export async function ready(ctx: Ctx, id: string): Promise<{ order: AppOrder }> {
  const { row, app } = await lockOrder(ctx, id)
  if (row.state !== 'accepted') throw conflict('app_order_answered', 'Somebody already answered this order')
  await finish(ctx, app, id, 'ready')
  return viewOf(ctx, id)
}

export async function handOver(ctx: Ctx, id: string): Promise<{ order: AppOrder }> {
  const { row, app } = await lockOrder(ctx, id)
  if (row.state !== 'accepted' && row.state !== 'ready') {
    throw conflict('app_order_answered', 'Somebody already answered this order')
  }
  await finish(ctx, app, id, 'handed_over')
  return viewOf(ctx, id)
}

/** The kitchen bumped a ticket: when it was the last one of an app order, the order is ready. */
export async function onLinesReady(ctx: Ctx, orderId: string): Promise<void> {
  const found = await ctx.tx
    .selectFrom('channels.appOrder')
    .select('id')
    .where('orderId', '=', orderId)
    .executeTakeFirst()
  if (!found) return
  if (!(await orderProgress(ctx, orderId))?.ready) return
  const { row, app } = await lockOrder(ctx, found.id)
  if (row.state === 'accepted') await finish(ctx, app, row.id, 'ready')
}

/** The till cancelled the order itself: the app must hear of it. */
export async function onOrderCancelled(ctx: Ctx, orderId: string): Promise<void> {
  const row = await ctx.tx
    .selectFrom('channels.appOrder')
    .selectAll()
    .where('orderId', '=', orderId)
    .executeTakeFirst()
  if (row?.state !== 'accepted') return
  const app = await account(ctx, row.appId)
  await change(ctx, row.id, { state: 'cancelled', reason: 'staff', closedAt: ctx.now.toISOString() })
  if (row.source === 'app') await queueReply(ctx, app, 'reject', row.id, { reason: 'other' }, row.ref)
  await touched(ctx)
}

/** The guest or the app cancelled. What the kitchen made is lost; what was not made goes back. */
export async function cancelByApp(
  ctx: Ctx,
  app: Account,
  id: string,
  said: { made?: boolean; reason?: string | undefined } = {},
): Promise<void> {
  const row = await find(ctx, id)
  if (!row || row.state === 'rejected' || row.state === 'cancelled') return
  if (row.state === 'handed_over') {
    // The food is gone. The sale stands until the statement shows what the app does about it.
    if (!row.problems.includes('cancelled_after_handover')) {
      await change(ctx, id, { problems: [...row.problems, 'cancelled_after_handover'] })
    }
    return
  }
  let creditNoteId: string | null = null
  if (row.invoiceId) {
    const reason = said.reason ?? `Cancelled by ${app.name}`
    const note = await issueCreditNote(ctx, { invoiceId: row.invoiceId, reason })
    creditNoteId = note.id
    await refunded(ctx, row, app, note.totals.totalFils, note.id)
    // The state is set first, so that hearing of the cancellation changes nothing more.
    await change(ctx, id, { state: 'cancelled' })
    if (row.orderId) await dropAppOrder(ctx, row.orderId, reason)
  } else if (row.orderId) {
    const progress = await orderProgress(ctx, row.orderId)
    if (progress?.status === 'open') {
      // The state is set first, so that hearing of the cancellation changes nothing more.
      await change(ctx, id, { state: 'cancelled' })
      await cancelOrder(ctx, row.orderId, {
        reason: `Cancelled by ${app.name}`,
        made: said.made ?? progress.started,
      })
    }
  }
  await change(ctx, id, {
    state: 'cancelled',
    reason: 'app',
    closedAt: ctx.now.toISOString(),
    ...(creditNoteId ? { totalFils: 0 } : {}),
  })
  await ctx.notify({
    kind: 'channels.cancelled',
    severity: 'warning',
    permission: 'channels.work_orders',
    params: { app: app.name, code: row.code },
    link: '/delivery-apps',
    dedupeKey: `channels.cancelled:${row.id}`,
  })
  await touched(ctx)
}

/** Takes a credited sale off what the app owes. */
export async function refunded(
  ctx: Ctx,
  row: AppOrderRow,
  app: Account,
  amountFils: number,
  creditNoteId: string,
): Promise<void> {
  const branch = await getBranch(ctx, ctx.branch)
  await ctx.emit('payments.refunded', {
    refundId: creditNoteId,
    paymentId: row.paymentId,
    purpose: 'check',
    referenceId: row.checkId ?? row.id,
    method: 'aggregator',
    amountFils,
    tipFils: 0,
    guestId: null,
    staffId: ctx.actor.kind === 'user' ? ctx.actor.id : null,
    shiftId: null,
    businessDay: businessDay(ctx.now, branch.closingHour),
    reason: app.name,
  })
}

export async function cancelTyped(
  ctx: Ctx,
  id: string,
  input: { made: boolean; reason?: string | undefined },
): Promise<{ order: AppOrder }> {
  const { row, app } = await lockOrder(ctx, id)
  if (row.state !== 'accepted' && row.state !== 'ready') {
    throw conflict('app_order_answered', 'Somebody already answered this order')
  }
  // With the sale written this gives money back: the same rule as any refund.
  if (row.invoiceId) {
    if (!input.reason) throw invalid('reason_needed', 'Say why the sale is taken back')
    await ctx.allow('payments.refund')
  }
  await cancelByApp(ctx, app, id, input)
  return { order: toView((await find(ctx, id)) ?? row, app) }
}

/** An order read off the app's own tablet. It is accepted there already, so it goes straight to the kitchen. */
export async function typeOrder(
  ctx: Ctx,
  input: z.output<typeof TypedOrderInput>,
): Promise<{ order: AppOrder }> {
  if (!(await runsThisBranch(ctx)))
    throw conflict('branch_elsewhere', 'This branch takes its orders on its own server')
  const app = await account(ctx, input.appId)
  if (input.ownDelivery && !input.address?.trim()) {
    throw invalid('address_needed', 'Type the address from the app first')
  }
  const code = orderCode(input.code)
  if (!code) throw invalid('app_code', 'Type the order number from the tablet')
  await lockCode(ctx, app.id, code)
  const known = await lately(ctx, app.id, code)
    .where('state', 'not in', ['rejected', 'cancelled'])
    .executeTakeFirst()
  if (known) {
    throw conflict(
      'app_order_exists',
      `Order ${code} is already here as number ${known.orderNumber ?? '?'}`,
      {
        code,
        number: known.orderNumber,
      },
    )
  }
  const menu: BuiltMenu = await buildMenu(ctx, app)
  const lines = input.lines.map((line): Stored => {
    const built = lineFor(menu, line.menuItemId, line.optionIds)
    const item = onApp(menu.items).find((i) => i.menuItemId === line.menuItemId)
    if (!built || !item) throw notFound('Menu item')
    return {
      sku: line.menuItemId,
      name: item.name,
      qty: line.qty,
      unitFils: built.unitFils,
      options: [],
      note: line.note || null,
      menuItemId: line.menuItemId,
      optionIds: line.optionIds,
    }
  })
  const total = lines.reduce((s, l) => s + l.qty * l.unitFils, 0)
  if (input.discountFils > total) throw invalid('app_discount', 'The discount is larger than the order')
  const branch = await getBranch(ctx, ctx.branch)
  const id = ctx.newId()
  const row = await ctx.tx
    .insertInto('channels.appOrder')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      appId: app.id,
      ref: `hand-${id}`,
      code,
      source: 'hand',
      state: 'waiting',
      paymentId: await stableId(ctx, 'payment', id),
      totalFils: total - input.discountFils,
      discountFils: input.discountFils,
      lines: json(lines),
      customerName: input.customerName || null,
      phone: input.phone || null,
      address: input.address || null,
      note: input.note || null,
      ownDelivery: input.ownDelivery,
      placedAt: ctx.now.toISOString(),
      businessDay: businessDay(ctx.now, branch.closingHour),
    })
    .returningAll()
    .executeTakeFirstOrThrow()
  const sent = await sendToKitchen(ctx, app, row)
  await touched(ctx)
  return { order: toView(sent, app) }
}

// The queue

export async function queue<D>(ctx: Ctx, describe: (app: Account) => Promise<D>) {
  const apps = await ctx.tx
    .selectFrom('channels.app')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .execute()
  const byId = new Map(apps.map((a) => [a.id, toAccount(a)]))
  const branch = await getBranch(ctx, ctx.branch)
  const since = addDays(businessDay(ctx.now, branch.closingHour), -1)
  const rows = await ctx.tx
    .selectFrom('channels.appOrder')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where((eb) =>
      eb.or([eb('state', 'in', ['waiting', 'accepted', 'ready']), eb('businessDay', '>', since)]),
    )
    .orderBy('placedAt')
    .orderBy('id')
    .execute()
  const views = rows.flatMap((row) => {
    const app = byId.get(row.appId)
    return app ? [toView(row, app)] : []
  })
  return {
    waiting: views.filter((v) => v.state === 'waiting'),
    active: views.filter((v) => v.state === 'accepted' || v.state === 'ready'),
    recent: views
      .filter((v) => !['waiting', 'accepted', 'ready'].includes(v.state))
      .reverse()
      .slice(0, 50),
    apps: await Promise.all([...byId.values()].filter((a) => !a.archivedAt).map(describe)),
    cutOff: byId.size > 0 && (await cutOff(ctx)),
  }
}

// Names an app uses

/** Says which dish an app's item is, and reads the waiting orders that had it again. */
export async function matchItem(
  ctx: Ctx,
  appId: string,
  externalId: string,
  menuItemId: string,
): Promise<void> {
  const app = await account(ctx, appId)
  const menu = await buildMenu(ctx, app)
  const dish = onApp(menu.items).find((i) => i.menuItemId === menuItemId)
  if (!dish) throw notFound('Menu item')
  await ctx.tx
    .insertInto('channels.itemMatch')
    .values({
      id: await stableId(ctx, 'match', appId, externalId),
      companyId: ctx.companyId,
      branchId: app.branchId,
      appId,
      externalId,
      externalName: externalId,
      menuItemId,
    })
    .onConflict((c) => c.columns(['appId', 'externalId']).doUpdateSet({ menuItemId }))
    .execute()
  if (await runsThisBranch(ctx)) {
    const waiting = await ctx.tx
      .selectFrom('channels.appOrder')
      .selectAll()
      .where('appId', '=', appId)
      .where('state', '=', 'waiting')
      .forUpdate()
      .execute()
    for (const row of waiting) {
      const inbound = await ctx.tx
        .selectFrom('channels.inbound')
        .select('content')
        .where('appId', '=', appId)
        .where('ref', '=', row.ref)
        .where('kind', '=', 'order')
        .executeTakeFirst()
      if (!inbound) continue
      const { lines, problems } = await readLines(ctx, app, inbound.content as AppOrderMessage)
      const kept = (row.problems as AppOrderProblem[]).filter((p) => p === 'came_late')
      await change(ctx, row.id, { lines: json(lines), problems: [...new Set([...problems, ...kept])] })
    }
  }
  await ctx.audit('channels.item_matched', {
    entity: 'delivery_app',
    entityId: appId,
    details: { app: app.name, name: dish.name, externalId },
  })
  await touched(ctx)
}

/** What a payout file can be short of because money was given back: these follow a credit note. */
const GIVEN_BACK = ['refund', 'value_differs', 'net_differs', 'missing']

/**
 * A credit note written on an app sale from anywhere else, such as the back office. The app then owes that much less,
 * the order is worth that much less in the app's figures, and what a payout file was short of because of it is settled.
 * Safe to run twice.
 */
export async function onCreditNote(ctx: Ctx, note: CreditNoteDocument): Promise<void> {
  const found = await ctx.tx
    .selectFrom('channels.appOrder')
    .select('id')
    .where('invoiceId', '=', note.invoiceId)
    .executeTakeFirst()
  if (!found) return
  const { row, app } = await lockOrder(ctx, found.id)
  // Cancelled by the app or reversed from a payout: the books heard of it there.
  if (row.state === 'cancelled') return
  await refunded(ctx, row, app, note.totals.totalFils, note.id)
  const { invoice, creditNotes } = await getInvoice(ctx, note.invoiceId)
  const left = (key: 'totalFils' | 'netFils') =>
    Math.max(0, invoice.totals[key] - creditNotes.reduce((s, n) => s + n.totals[key], 0))
  let back = row.totalFils - left('totalFils')
  await change(ctx, row.id, { totalFils: left('totalFils'), netFils: left('netFils') })
  const short = await ctx.tx
    .selectFrom('channels.difference')
    .select(['id', 'claimFils'])
    .where('appOrderId', '=', row.id)
    .where('state', '=', 'open')
    .where('kind', 'in', GIVEN_BACK)
    .where('claimFils', '>', 0)
    .orderBy('id')
    .forUpdate()
    .execute()
  for (const difference of short) {
    if (back <= 0) break
    const off = Math.min(back, difference.claimFils)
    back -= off
    await ctx.tx
      .updateTable('channels.difference')
      .set({
        claimFils: difference.claimFils - off,
        ...(off === difference.claimFils ? { state: 'reversed' as const } : {}),
      })
      .where('id', '=', difference.id)
      .execute()
  }
  await touched(ctx)
}
