import type {
  Batch,
  BatchDetail,
  BodyOf,
  complianceApi,
  EventPayload,
  RecallContact,
} from '@mubinflow/contracts'
import { addDays, businessDay, localDate } from '@mubinflow/core'
import { deliveryLimits, outside, RECALL_AUTHORITY } from '@mubinflow/uae-rules'
import type { Selectable } from 'kysely'
import { can } from '../../../platform/actor.ts'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import type { DB } from '../../../platform/db-types.ts'
import { conflict, forbidden, invalid, notFound } from '../../../platform/errors.ts'
import { runsCompanyWork, runsThisBranch } from '../../../platform/responsibility.ts'
import { itemIndex } from '../../catalog/index.ts'
import { guestContact } from '../../guests/index.ts'
import { getBranch } from '../../identity/index.ts'
import { ingredientsOfDishes } from '../../stock/index.ts'
import { warnOil } from './fryers.ts'
import { idOf } from './setup.ts'
import { own, PENALTY_PARAMS, today } from './shared.ts'

type Row = Selectable<DB['compliance.batch']>

/**
 * Stock does not tell us when a batch ran out. A batch without an expiry date is taken to be in use for
 * this many days.
 */
const USE_DAYS = 14

// A lot is what a supplier delivered under one batch code. Without a code, only that one receipt.
const lotOf = (b: Row) => (b.batchCode ? `${b.supplierId}|${b.ingredientId}|${b.batchCode}` : `row|${b.id}`)

async function lotRows(ctx: Ctx, batch: Row): Promise<Row[]> {
  if (!batch.batchCode) return [batch]
  return ctx.tx
    .selectFrom('compliance.batch')
    .selectAll()
    .where('supplierId', '=', batch.supplierId)
    .where('ingredientId', '=', batch.ingredientId)
    .where('batchCode', '=', batch.batchCode)
    .orderBy('receivedOn')
    .execute()
}

async function toBatches(ctx: Ctx, rows: Row[]): Promise<Batch[]> {
  if (rows.length === 0) return []
  const blocked = await ctx.tx
    .selectFrom('compliance.recall')
    .select('batchId')
    .where(
      'batchId',
      'in',
      rows.map((r) => r.id),
    )
    .where('releasedAt', 'is', null)
    .execute()
  const ids = new Set(blocked.map((b) => b.batchId))
  const day = today(ctx)
  return rows.map((r) => ({
    id: r.id,
    branchId: r.branchId,
    supplierName: r.supplierName,
    supplierNameAr: r.supplierNameAr,
    ingredientName: r.ingredientName,
    ingredientNameAr: r.ingredientNameAr,
    batchCode: r.batchCode,
    qty: r.qty,
    baseUnit: r.baseUnit as Batch['baseUnit'],
    receivedOn: r.receivedOn,
    expiresOn: r.expiresOn,
    temperatureTenthC: r.temperatureTenthC,
    tooWarm: r.tooWarm,
    blocked: ids.has(r.id),
    expired: !!r.expiresOn && r.expiresOn < day,
  }))
}

export async function listBatches(
  ctx: Ctx,
  query: { search?: string | undefined; from?: string; to?: string },
): Promise<Batch[]> {
  let select = ctx.tx.selectFrom('compliance.batch').selectAll().where('branchId', '=', ctx.branch)
  if (query.from) select = select.where('receivedOn', '>=', query.from)
  if (query.to) select = select.where('receivedOn', '<=', query.to)
  if (query.search) {
    const like = `%${query.search.replace(/[%_\\]/g, '\\$&')}%`
    select = select.where((eb) =>
      eb.or([
        eb('batchCode', 'ilike', like),
        eb('ingredientName', 'ilike', like),
        eb('ingredientNameAr', 'ilike', like),
        eb('supplierName', 'ilike', like),
        eb('supplierNameAr', 'ilike', like),
      ]),
    )
  }
  return toBatches(ctx, await select.orderBy('receivedOn', 'desc').orderBy('id', 'desc').limit(500).execute())
}

async function batchRow(ctx: Ctx, id: string): Promise<Row> {
  const row = await ctx.tx
    .selectFrom('compliance.batch')
    .selectAll()
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()
  if (!row) throw notFound('Batch')
  return row
}

const min = (...days: (string | null | undefined)[]) =>
  days.filter((d): d is string => !!d).sort()[0] as string

function window(ctx: Ctx, batch: Row, blockedOn: string | null) {
  const usedFrom = batch.receivedOn
  const end = min(batch.expiresOn ?? addDays(usedFrom, USE_DAYS), blockedOn, today(ctx))
  return { usedFrom, usedTo: [usedFrom, end].sort()[1] ?? usedFrom }
}

const menuNames = async (ctx: Ctx) =>
  new Map((await itemIndex(ctx)).map((i) => [i.id, own(i.name, i.nameAr)]))

/** What was sent to the kitchen in those days, without the dishes whose recipe says they had none of it. */
async function linesFrom(ctx: Ctx, batch: Row, from: string, to: string) {
  const sent = await ctx.tx
    .selectFrom('compliance.sentLine')
    .select(['orderId', 'menuItemId', 'qty', 'businessDay'])
    .where('branchId', '=', ctx.branch)
    .where('businessDay', '>=', from)
    .where('businessDay', '<=', to)
    .orderBy('businessDay')
    .execute()
  const recipes = await ingredientsOfDishes(ctx)
  const lines = sent.filter((l) => {
    const known = l.menuItemId ? recipes.get(l.menuItemId) : undefined
    return !known || known.has(batch.ingredientId)
  })
  return { lines, recipes }
}

/** The guests with a profile among those orders. Who else ate there is not known to anybody. */
export async function batchContacts(ctx: Ctx, id: string): Promise<RecallContact[]> {
  const row = await batchRow(ctx, id)
  const { usedFrom, usedTo } = window(ctx, row, null)
  const { lines } = await linesFrom(ctx, row, usedFrom, usedTo)
  if (lines.length === 0) return []
  const dayOf = new Map(lines.map((l) => [l.orderId, l.businessDay]))
  const visits = await ctx.tx
    .selectFrom('compliance.orderGuest')
    .select(['orderId', 'guestId'])
    .where('branchId', '=', ctx.branch)
    .where('orderId', 'in', [...dayOf.keys()])
    .execute()
  const contacts: RecallContact[] = []
  for (const [guestId, seen] of Map.groupBy(visits, (v) => v.guestId)) {
    const guest = await guestContact(ctx, { id: guestId })
    if (!guest) continue
    const lastOn = seen
      .map((v) => dayOf.get(v.orderId) as string)
      .sort()
      .at(-1) as string
    contacts.push({ guestId, name: guest.name, phone: guest.phone, language: guest.language, lastOn })
  }
  await ctx.audit('compliance.recall_contacts_seen', {
    entity: 'batch',
    entityId: id,
    details: { count: contacts.length },
  })
  return contacts.sort((a, b) => b.lastOn.localeCompare(a.lastOn))
}

export async function noteGuest(ctx: Ctx, orderId: string, guestId: string | null): Promise<void> {
  const branchId = ctx.branchId
  if (!branchId || !guestId) return
  await ctx.tx
    .insertInto('compliance.orderGuest')
    .values({ id: ctx.newId(), companyId: ctx.companyId, branchId, orderId, guestId })
    .onConflict((c) => c.columns(['branchId', 'orderId', 'guestId']).doNothing())
    .execute()
}

export async function batchDetail(ctx: Ctx, id: string): Promise<BatchDetail> {
  const row = await batchRow(ctx, id)
  const recall = await ctx.tx
    .selectFrom('compliance.recall')
    .selectAll()
    .where('batchId', '=', id)
    .orderBy('blockedAt', 'desc')
    .executeTakeFirst()
  const actions = recall
    ? await ctx.tx
        .selectFrom('compliance.recallAction')
        .selectAll()
        .where('recallId', '=', recall.id)
        .orderBy('at')
        .orderBy('id')
        .execute()
    : []
  const { usedFrom, usedTo } = window(
    ctx,
    row,
    recall && !recall.releasedAt ? localDate(new Date(recall.blockedAt)) : null,
  )
  const { lines, recipes } = await linesFrom(ctx, row, usedFrom, usedTo)
  const names = await menuNames(ctx)
  const days = [...Map.groupBy(lines, (l) => l.businessDay)].map(([businessDay, dayLines]) => ({
    businessDay,
    orders: new Set(dayLines.map((l) => l.orderId)).size,
    items: [...Map.groupBy(dayLines, (l) => l.menuItemId)]
      .map(([menuItemId, sold]) => ({
        menuItemId,
        name: menuItemId ? (names.get(menuItemId) ?? null) : null,
        qty: sold.reduce((sum, l) => sum + l.qty, 0),
        ...(menuItemId && !recipes.has(menuItemId) ? { noRecipe: true } : {}),
      }))
      .sort((a, b) => b.qty - a.qty),
  }))
  const others = (await lotRows(ctx, row)).filter(
    (r) => r.branchId !== ctx.branch && can(ctx.actor, 'compliance.view', r.branchId),
  )
  const [batch] = await toBatches(ctx, [row])
  if (!batch) throw notFound('Batch')
  return {
    ...batch,
    usedFrom,
    usedTo,
    days,
    orderIds: [...new Set(lines.map((l) => l.orderId))].slice(0, 1000),
    elsewhere: await toBatches(ctx, others),
    authority: RECALL_AUTHORITY[(await getBranch(ctx, batch.branchId)).emirate],
    recall: recall
      ? {
          reason: recall.reason,
          blockedByName: recall.blockedByName,
          blockedAt: recall.blockedAt,
          releasedAt: recall.releasedAt,
          actions: actions.map((a) => ({
            action: a.action,
            qty: a.qty,
            note: a.note,
            byName: a.byName,
            at: a.at,
          })),
        }
      : null,
  }
}

/** From a complaint back to the batches: what was sold that day and what was in use. */
export async function traceDay(ctx: Ctx, day: string) {
  const lines = await ctx.tx
    .selectFrom('compliance.sentLine')
    .select(['menuItemId', 'qty'])
    .where('branchId', '=', ctx.branch)
    .where('businessDay', '=', day)
    .execute()
  const names = await menuNames(ctx)
  const items = [...Map.groupBy(lines, (l) => l.menuItemId)]
    .flatMap(([menuItemId, sold]) =>
      menuItemId
        ? [
            {
              menuItemId,
              name: names.get(menuItemId) ?? own('?'),
              qty: sold.reduce((sum, l) => sum + l.qty, 0),
            },
          ]
        : [],
    )
    .sort((a, b) => b.qty - a.qty)
  const received = await ctx.tx
    .selectFrom('compliance.batch')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('receivedOn', '<=', day)
    .where((eb) =>
      eb.or([
        eb('expiresOn', '>=', day),
        eb.and([eb('expiresOn', 'is', null), eb('receivedOn', '>=', addDays(day, -USE_DAYS))]),
      ]),
    )
    .orderBy('receivedOn', 'desc')
    .execute()
  return { items, batches: await toBatches(ctx, received) }
}

const blockedEvent = (b: Row) => ({
  ingredientId: b.ingredientId,
  supplierId: b.supplierId,
  batchCode: b.batchCode,
  batchId: b.stockBatchId,
})

/** Tells stock, on the server that runs the branch. Another server hears of it through sync, in settleArrivals. */
async function announce(ctx: Ctx, rows: readonly Row[], reason: string | null): Promise<void> {
  for (const row of rows) {
    const branch = ctx.inBranch(row.branchId)
    if (!(await runsThisBranch(branch))) continue
    if (reason === null) await branch.emit('compliance.batch_released', blockedEvent(row))
    else await branch.emit('compliance.batch_blocked', { ...blockedEvent(row), reason })
  }
}

/** The stock batches of the branch that must not be used now. */
export async function blockedStock(ctx: Ctx): Promise<ReadonlySet<string>> {
  const rows = await ctx.tx
    .selectFrom('compliance.recall as r')
    .innerJoin('compliance.batch as b', 'b.id', 'r.batchId')
    .select('b.stockBatchId')
    .where('r.branchId', '=', ctx.branch)
    .where('r.releasedAt', 'is', null)
    .where('b.stockBatchId', 'is not', null)
    .execute()
  return new Set(rows.flatMap((r) => r.stockBatchId ?? []))
}

/** Blocks the whole lot, in every branch that received it. */
export async function blockBatch(ctx: Ctx, id: string, reason: string) {
  const batch = await batchRow(ctx, id)
  await ctx.lock(`compliance.lot:${lotOf(batch)}`)
  const rows = await lotRows(ctx, batch)
  const open = await ctx.tx
    .selectFrom('compliance.recall')
    .select('batchId')
    .where(
      'batchId',
      'in',
      rows.map((r) => r.id),
    )
    .where('releasedAt', 'is', null)
    .execute()
  const already = new Set(open.map((r) => r.batchId))
  if (already.has(id)) throw conflict('already_blocked', 'This batch is already blocked')
  for (const row of rows) {
    if (already.has(row.id)) continue
    await insertRecall(ctx, row, reason, ctx.actor.name)
    await ctx.notify({
      kind: 'compliance.batch_blocked',
      severity: 'critical',
      params: { name: row.ingredientName ?? '', code: row.batchCode ?? '' },
      link: '/compliance/trace',
      permission: 'compliance.record',
      branchId: row.branchId,
      dedupeKey: `compliance.blocked:${row.id}:${ctx.now.toISOString()}`,
    })
  }
  await announce(
    ctx,
    rows.filter((r) => !already.has(r.id)),
    reason,
  )
  await ctx.audit('compliance.batch_blocked', {
    entity: 'batch',
    entityId: id,
    details: { reason, code: batch.batchCode, branches: rows.length },
  })
  await ctx.live('compliance', { branchId: null })
  return { ok: true as const }
}

async function insertRecall(ctx: Ctx, batch: Row, reason: string, byName: string): Promise<void> {
  const { n } = await ctx.tx
    .selectFrom('compliance.recall')
    .select((eb) => eb.fn.countAll<number>().as('n'))
    .where('batchId', '=', batch.id)
    .executeTakeFirstOrThrow()
  await ctx.tx
    .insertInto('compliance.recall')
    .values({
      // The cloud and a venue blocking the same batch make one row.
      id: idOf(ctx, batch.branchId, 'recall', batch.id, String(n)),
      companyId: ctx.companyId,
      branchId: batch.branchId,
      batchId: batch.id,
      reason,
      blockedByName: byName,
      blockedAt: ctx.now.toISOString(),
    })
    .execute()
}

export async function recallAction(ctx: Ctx, id: string, body: BodyOf<typeof complianceApi.recallAction>) {
  const batch = await batchRow(ctx, id)
  await ctx.lock(`compliance.lot:${lotOf(batch)}`)
  const recall = await ctx.tx
    .selectFrom('compliance.recall')
    .select('id')
    .where('batchId', '=', id)
    .where('releasedAt', 'is', null)
    .executeTakeFirst()
  if (!recall) throw invalid('not_blocked', 'Block the batch first')
  const actionId = ctx.newId()
  await ctx.tx
    .insertInto('compliance.recallAction')
    .values({
      id: actionId,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      recallId: recall.id,
      action: body.action,
      qty: body.qty ?? null,
      note: body.note || null,
      byName: ctx.actor.name,
      at: ctx.now.toISOString(),
    })
    .execute()
  if (body.action === 'released') {
    if (!body.note) throw invalid('release_reason_needed', 'Say why it is safe to use again')
    const rows = await lotRows(ctx, batch)
    // Releasing frees the lot everywhere, so it takes the right to do that in every branch that has it.
    if (rows.some((r) => !can(ctx.actor, 'compliance.manage', r.branchId))) {
      throw forbidden('compliance.manage')
    }
    await ctx.tx
      .updateTable('compliance.recall')
      .set({ releasedAt: ctx.now.toISOString() })
      .where(
        'batchId',
        'in',
        rows.map((r) => r.id),
      )
      .where('releasedAt', 'is', null)
      .execute()
    await announce(ctx, rows, null)
  }
  if (body.action === 'disposed' && body.qty) {
    await ctx.emit('compliance.batch_disposed', {
      ...blockedEvent(batch),
      actionId,
      qty: body.qty,
      note: body.note || null,
      byName: ctx.actor.name,
    })
  }
  await ctx.audit('compliance.recall_action', {
    entity: 'batch',
    entityId: id,
    details: { ...body },
  })
  await ctx.live('compliance', { branchId: null })
  return { ok: true as const }
}

// ----- From events -----

/**
 * Recalls and batches that came from the other server. Events do not travel, so the server in charge of the
 * branch tells stock here. The cloud, which sees every branch, blocks the rest of a blocked lot.
 */
export async function settleArrivals(ctx: Ctx, table: string, ids: string[]): Promise<void> {
  if (table === 'compliance.recall') {
    const recalls = await ctx.tx
      .selectFrom('compliance.recall')
      .select(['batchId', 'branchId', 'reason', 'releasedAt'])
      .where('id', 'in', ids)
      .execute()
    for (const recall of recalls) {
      const batch = await ctx.tx
        .selectFrom('compliance.batch')
        .selectAll()
        .where('id', '=', recall.batchId)
        .executeTakeFirst()
      if (!batch) continue
      await announce(ctx, [batch], recall.releasedAt ? null : recall.reason)
      if (!recall.releasedAt && (await runsCompanyWork(ctx))) await blockRestOfLot(ctx, batch)
    }
  } else if (table === 'compliance.batch' && (await runsCompanyWork(ctx))) {
    const batches = await ctx.tx.selectFrom('compliance.batch').selectAll().where('id', 'in', ids).execute()
    for (const batch of batches) await blockRestOfLot(ctx, batch)
  }
}

/** Blocks every delivery of a blocked lot that nobody has decided about yet. */
async function blockRestOfLot(ctx: Ctx, batch: Row): Promise<void> {
  await ctx.lock(`compliance.lot:${lotOf(batch)}`)
  const rows = await lotRows(ctx, batch)
  const recalls = await ctx.tx
    .selectFrom('compliance.recall')
    .select(['batchId', 'reason', 'releasedAt'])
    .where(
      'batchId',
      'in',
      rows.map((r) => r.id),
    )
    .execute()
  const open = recalls.find((r) => r.releasedAt === null)
  if (!open) return
  const decided = new Set(recalls.map((r) => r.batchId))
  for (const row of rows) {
    if (decided.has(row.id)) continue
    await insertRecall(ctx, row, open.reason, ctx.actor.name)
    await ctx.notify({
      kind: 'compliance.batch_blocked',
      severity: 'critical',
      params: { name: row.ingredientName ?? '', code: row.batchCode ?? '' },
      link: '/compliance/trace',
      permission: 'compliance.record',
      branchId: row.branchId,
      dedupeKey: `compliance.blocked_arrival:${row.id}`,
    })
    await announce(ctx, [row], open.reason)
  }
}

export async function receiveGoods(ctx: Ctx, payload: EventPayload<'purchasing.goods_received'>) {
  const branchId = ctx.branchId
  if (!branchId) return
  for (const [lineNo, line] of payload.lines.entries()) {
    const temp = line.temperatureTenthC
    // Without knowing how it is kept, only warmer than chilled food may be is certainly wrong for a cold item.
    // A lower bound is judged at receipt, where the person is told.
    const tooWarm = temp !== null && outside(temp, deliveryLimits(line.storage ?? 'chilled')) === 'too_warm'
    const inserted = await ctx.tx
      .insertInto('compliance.batch')
      .values({
        id: ctx.newId(),
        companyId: ctx.companyId,
        branchId,
        receiptId: payload.receiptId,
        lineNo,
        supplierId: payload.supplierId,
        supplierName: payload.supplierName ?? null,
        supplierNameAr: payload.supplierNameAr ?? null,
        ingredientId: line.ingredientId,
        ingredientName: line.ingredientName ?? null,
        ingredientNameAr: line.ingredientNameAr ?? null,
        stockBatchId: line.batchId,
        batchCode: line.batchCode,
        qty: line.qty,
        baseUnit: line.baseUnit ?? null,
        receivedOn: payload.receivedOn,
        expiresOn: line.expiresOn,
        temperatureTenthC: temp,
        storage: line.storage ?? null,
        tooWarm,
      })
      .onConflict((c) => c.columns(['companyId', 'receiptId', 'lineNo']).doNothing())
      .returningAll()
      .executeTakeFirst()
    if (!inserted) continue
    if (tooWarm) {
      await ctx.notify({
        kind: 'compliance.received_warm',
        severity: 'critical',
        params: {
          name: line.ingredientName ?? line.batchCode ?? '',
          temp: (temp ?? 0) / 10,
          ...PENALTY_PARAMS,
        },
        link: '/compliance/trace',
        permission: 'compliance.manage',
        dedupeKey: `compliance.warm:${inserted.id}`,
      })
    }
    // More of a blocked lot is blocked on arrival.
    await ctx.lock(`compliance.lot:${lotOf(inserted)}`)
    const others = (await lotRows(ctx, inserted)).map((r) => r.id).filter((id) => id !== inserted.id)
    if (others.length === 0) continue
    const recall = await ctx.tx
      .selectFrom('compliance.recall')
      .select('reason')
      .where('batchId', 'in', others)
      .where('releasedAt', 'is', null)
      .executeTakeFirst()
    if (recall) {
      await insertRecall(ctx, inserted, recall.reason, ctx.actor.name)
      await ctx.notify({
        kind: 'compliance.batch_blocked',
        severity: 'critical',
        params: { name: inserted.ingredientName ?? '', code: inserted.batchCode ?? '' },
        link: '/compliance/trace',
        permission: 'compliance.record',
        dedupeKey: `compliance.blocked_arrival:${inserted.id}`,
      })
      await announce(ctx, [inserted], recall.reason)
    }
  }
  await ctx.live('compliance', { branchId })
}

export async function noteSentLines(ctx: Ctx, payload: EventPayload<'ordering.lines_sent'>, sentAt: string) {
  const branchId = ctx.branchId
  if (!branchId) return
  await noteGuest(ctx, payload.orderId, payload.guestId)
  await ctx.tx
    .insertInto('compliance.sentLine')
    .values(
      payload.lines.map((line) => ({
        id: ctx.newId(),
        companyId: ctx.companyId,
        branchId,
        orderId: payload.orderId,
        lineId: line.lineId,
        part: line.part ?? 0,
        menuItemId: line.menuItemId,
        qty: line.qty,
        channel: payload.channel,
        businessDay: payload.businessDay,
        sentAt,
      })),
    )
    .onConflict((c) => c.columns(['companyId', 'lineId', 'part']).doNothing())
    .execute()
  await warnOil(ctx)
}

const DEVIATION_ACTIONS = {
  refused: 'Refused at the door',
  too_warm: 'Accepted although too warm',
  too_cold: 'Accepted although too cold',
  expired: 'Accepted although past its date',
  supplier_licence: 'Accepted from a supplier whose licence has run out',
} as const

/** Refused goods and what was taken in spite of a problem are food safety records of the delivery. */
export async function noteDeviations(ctx: Ctx, payload: EventPayload<'purchasing.goods_deviation'>) {
  const branchId = ctx.branchId
  if (!branchId) return
  const { closingHour } = await getBranch(ctx, branchId)
  for (const line of payload.lines) {
    await ctx.tx
      .insertInto('compliance.safetyLog')
      .values({
        // The same event twice makes the same row.
        id: idOf(ctx, branchId, 'deviation', payload.receiptId, String(line.lineNo), line.problem),
        companyId: ctx.companyId,
        branchId,
        kind: 'delivery',
        subject: `${line.ingredientName}: ${payload.supplierName}`,
        businessDay: businessDay(ctx.now, closingHour),
        tempTenthC: line.temperatureTenthC,
        data: json({ receiptId: payload.receiptId, batchCode: line.batchCode }),
        result: 'fail',
        problem: line.problem,
        correctiveAction: line.note ?? DEVIATION_ACTIONS[line.problem],
        userId: ctx.actor.kind === 'user' ? ctx.actor.id : null,
        userName: ctx.actor.name,
        recordedAt: ctx.now.toISOString(),
      })
      .onConflict((c) => c.doNothing())
      .execute()
  }
  await ctx.live('compliance.checks', { branchId })
}

/** A delivery to a guest that took too long is a deviation in the food safety records. */
export async function noteSlowDelivery(ctx: Ctx, payload: EventPayload<'channels.delivery_overtime'>) {
  const branchId = ctx.branchId
  if (!branchId) return
  const { closingHour } = await getBranch(ctx, branchId)
  await ctx.tx
    .insertInto('compliance.safetyLog')
    .values({
      id: idOf(ctx, branchId, 'slow_delivery', payload.deliveryId, String(payload.minutes)),
      companyId: ctx.companyId,
      branchId,
      kind: 'delivery',
      subject: `#${payload.orderNumber}: ${payload.driverName}`,
      businessDay: businessDay(ctx.now, closingHour),
      data: json({ deliveryId: payload.deliveryId, minutes: payload.minutes }),
      result: 'fail',
      problem: 'too_long',
      correctiveAction: `Out for ${payload.minutes} minutes without temperature control`,
      userName: ctx.actor.name,
      recordedAt: ctx.now.toISOString(),
    })
    .onConflict((c) => c.doNothing())
    .execute()
  await ctx.live('compliance.checks', { branchId })
}
