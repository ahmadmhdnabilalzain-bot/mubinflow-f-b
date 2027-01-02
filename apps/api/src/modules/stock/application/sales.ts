import type { EventPayload } from '@mubinflow/contracts'
import { addDays, costOf, localDate, microToFils, movingAverage, unitCostFrom } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { runsCompanyWork } from '../../../platform/responsibility.ts'
import { itemIndex } from '../../catalog/index.ts'
import { fromStock, usableQuantities } from '../domain/recipes.ts'
import { returnShare } from '../domain/stock.ts'
import { loadBook } from './book.ts'
import { noteConsigned } from './consigned.ts'
import { type Move, post } from './movements.ts'
import { alertDearBill } from './price-check.ts'
import { alertPriceRises, dishCosts } from './recipes.ts'
import { recostSales } from './recost.ts'
import { bookInUse } from './substitutes.ts'
import { noteUsage } from './usage.ts'

/** The dish within a set that a line or a stored row is about. 0 is the item itself. */
const partOf = (line: { part?: number | undefined }) => line.part ?? 0
const keyOf = (line: { lineId: string; part?: number | undefined }) => `${line.lineId}/${partOf(line)}`
/** Two dishes of one set can use the same ingredient, so their movements are told apart. */
const lineKeyOf = (part: number) => (part === 0 ? '' : `part ${part}`)

/** Lines went to the kitchen: their ingredients leave stock and their cost is fixed for good. */
export async function onLinesSent(ctx: Ctx, event: EventPayload<'ordering.lines_sent'>): Promise<void> {
  for (const lineId of [...new Set(event.lines.map((l) => l.lineId))].sort()) {
    await ctx.lock(`stock.line:${lineId}`)
  }
  const done = new Set(
    (
      await ctx.tx
        .selectFrom('stock.saleLine')
        .select(['lineId', 'part'])
        .where(
          'lineId',
          'in',
          event.lines.map((l) => l.lineId),
        )
        .execute()
    ).map(keyOf),
  )
  const fresh = event.lines.filter((l) => !done.has(keyOf(l)))
  if (fresh.length === 0) return
  const book = await bookInUse(ctx)
  const byWeight = new Set(
    book.recipes.size === 0
      ? []
      : (await itemIndex(ctx)).filter((i) => i.soldBy === 'weight').map((i) => i.id),
  )
  const voidedEarly = await ctx.tx
    .selectFrom('stock.saleVoid')
    .select(['lineId', 'part', 'qty'])
    .where(
      'lineId',
      'in',
      fresh.map((l) => l.lineId),
    )
    .where('made', '=', false)
    .execute()

  const moves: Move[] = []
  const costed: EventPayload<'stock.sale_costed'>['lines'] = []
  for (const line of fresh) {
    const qty = Math.max(
      0,
      line.qty - voidedEarly.filter((v) => keyOf(v) === keyOf(line)).reduce((s, v) => s + v.qty, 0),
    )
    const usable = usableQuantities(book, {
      menuItemId: line.menuItemId,
      qty,
      byWeight: line.menuItemId !== null && byWeight.has(line.menuItemId),
      options: line.options,
      channel: event.channel,
    })
    let costFils = 0
    let incomplete = false
    if (usable) {
      let micro = 0
      for (const [ingredientId, gross] of fromStock(book, usable)) {
        const { cost, missing } = book.unit(ingredientId)
        const value = costOf(gross, cost)
        micro += value
        incomplete ||= missing.length > 0
        moves.push({
          ingredientId,
          qty: -gross,
          kind: 'sale',
          sourceId: line.lineId,
          lineKey: lineKeyOf(partOf(line)),
          valueMicro: -value,
        })
      }
      costFils = microToFils(micro)
      costed.push({ lineId: line.lineId, menuItemId: line.menuItemId, costFils, incomplete })
    }
    await ctx.tx
      .insertInto('stock.saleLine')
      .values({
        id: ctx.newId(),
        companyId: ctx.companyId,
        branchId: ctx.branch,
        lineId: line.lineId,
        part: partOf(line),
        orderId: event.orderId,
        menuItemId: line.menuItemId,
        qty: line.qty,
        channel: event.channel,
        businessDay: event.businessDay,
        costFils,
        incomplete,
        hasRecipe: usable !== null,
      })
      .execute()
  }
  await post(ctx, moves, event.businessDay)
  if (costed.length === 0) return
  await ctx.emit('stock.sale_costed', {
    orderId: event.orderId,
    channel: event.channel,
    businessDay: event.businessDay,
    lines: costed,
    costFils: costed.reduce((s, l) => s + l.costFils, 0),
  })
}

/** A sent line was cancelled. Food that was not made goes back on the shelf. */
export async function onLineVoided(
  ctx: Ctx,
  event: EventPayload<'ordering.line_voided'>,
  eventId: string,
): Promise<void> {
  const { qty } = event.line
  // A part cancelled off a line has its own id, but its ingredients left stock under the line that was sent.
  const lineId = event.sentAsLineId ?? event.line.lineId
  const part = partOf(event.line)
  await ctx.lock(`stock.line:${lineId}`)
  const seen = await ctx.tx
    .selectFrom('stock.saleVoid')
    .select('id')
    .where('eventId', '=', eventId)
    .executeTakeFirst()
  if (seen) return
  const sale = await ctx.tx
    .selectFrom('stock.saleLine')
    .select(['qty', 'costFils'])
    .where('lineId', '=', lineId)
    .where('part', '=', part)
    .executeTakeFirst()
  const undone = await undoneVoids(ctx, [lineId])
  const all = await ctx.tx
    .selectFrom('stock.saleVoid')
    .select(['id', 'qty'])
    .where('lineId', '=', lineId)
    .where('part', '=', part)
    .where('made', '=', false)
    .where('applied', '=', true)
    .execute()
  const earlier = all.filter((v) => !undone.has(v.id))
  await ctx.tx
    .insertInto('stock.saleVoid')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      lineId,
      part,
      eventId,
      qty,
      // Thrown away, it comes back off the sale like food never made, and then leaves as waste.
      made: event.made && !event.thrownAway,
      applied: sale !== undefined,
    })
    .execute()
  if (!sale || (event.made && !event.thrownAway)) return
  const before = earlier.reduce((s, v) => s + v.qty, 0)
  const taken = await ctx.tx
    .selectFrom('stock.movement')
    .select(['ingredientId', 'placeId', 'batchId', 'qty', 'valueMicro'])
    .where('sourceId', '=', lineId)
    .where('kind', '=', 'sale')
    .where('lineKey', '=', lineKeyOf(part))
    .execute()
  await post(
    ctx,
    taken.map((m) => ({
      ingredientId: m.ingredientId,
      placeId: m.placeId,
      batchId: m.batchId,
      qty: returnShare(-m.qty, sale.qty, before, qty),
      valueMicro: returnShare(-m.valueMicro, sale.qty, before, qty),
      kind: 'sale_reversed' as const,
      sourceId: lineId,
      lineKey: eventId,
    })),
    event.businessDay,
  )
  const valueFils = returnShare(sale.costFils, sale.qty, before, qty)
  if (valueFils !== 0) {
    await ctx.emit('stock.value_changed', {
      sourceId: eventId,
      kind: 'sale_reversed',
      valueFils,
      businessDay: event.businessDay,
    })
  }
  if (!event.thrownAway || taken.length === 0) return
  const logId = ctx.newId()
  const wasted = taken.map((m) => ({
    ingredientId: m.ingredientId,
    placeId: m.placeId,
    batchId: m.batchId,
    qty: -returnShare(-m.qty, sale.qty, before, qty),
    valueMicro: -returnShare(-m.valueMicro, sale.qty, before, qty),
    kind: 'waste' as const,
    sourceId: logId,
    note: event.reason,
  }))
  await post(ctx, wasted, event.businessDay)
  await noteUsage(ctx, {
    id: logId,
    day: event.businessDay,
    kind: 'waste',
    menuItemId: event.line.menuItemId,
    qty,
    reason: 'order_cancelled',
    note: event.reason,
    valueMicro: wasted.reduce((sum, m) => sum - m.valueMicro, 0),
    byName: event.byName ?? ctx.actor.name,
  })
}

/** Cancellations that were taken back when the dish was made after all. */
export async function undoneVoids(ctx: Ctx, lineIds: readonly string[]): Promise<Set<string>> {
  if (lineIds.length === 0) return new Set()
  const rows = await ctx.tx
    .selectFrom('stock.saleRestore')
    .select('voidIds')
    .where('lineId', 'in', lineIds)
    .execute()
  return new Set(rows.flatMap((r) => r.voidIds))
}

/**
 * A dish that was given up is made after all: what its cancellations put back on the shelf leaves it again. What was
 * thrown away stays written down as waste, and the dish uses its ingredients a second time.
 */
export async function onLineRestored(
  ctx: Ctx,
  event: EventPayload<'ordering.line_restored'>,
  eventId: string,
): Promise<void> {
  const { lineId } = event.line
  const part = partOf(event.line)
  await ctx.lock(`stock.line:${lineId}`)
  const sale = await ctx.tx
    .selectFrom('stock.saleLine')
    .select(['qty', 'costFils'])
    .where('lineId', '=', lineId)
    .where('part', '=', part)
    .executeTakeFirst()
  const undone = await undoneVoids(ctx, [lineId])
  const voids = (
    await ctx.tx
      .selectFrom('stock.saleVoid')
      .select(['id', 'qty'])
      .where('lineId', '=', lineId)
      .where('part', '=', part)
      .where('made', '=', false)
      .where('applied', '=', true)
      .execute()
  ).filter((v) => !undone.has(v.id))
  if (!sale || voids.length === 0) return
  const back = voids.reduce((sum, v) => sum + v.qty, 0)
  await ctx.tx
    .insertInto('stock.saleRestore')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      lineId,
      part,
      eventId,
      voidIds: voids.map((v) => v.id),
    })
    .execute()
  const taken = await ctx.tx
    .selectFrom('stock.movement')
    .select(['ingredientId', 'placeId', 'batchId', 'qty', 'valueMicro'])
    .where('sourceId', '=', lineId)
    .where('kind', '=', 'sale')
    .where('lineKey', '=', lineKeyOf(part))
    .execute()
  await post(
    ctx,
    taken.map((m) => ({
      ingredientId: m.ingredientId,
      placeId: m.placeId,
      batchId: m.batchId,
      qty: -returnShare(-m.qty, sale.qty, 0, back),
      valueMicro: -returnShare(-m.valueMicro, sale.qty, 0, back),
      kind: 'sale' as const,
      sourceId: lineId,
      lineKey: eventId,
    })),
    event.businessDay,
  )
  const valueFils = returnShare(sale.costFils, sale.qty, 0, back)
  if (valueFils !== 0) {
    await ctx.emit('stock.value_changed', {
      sourceId: eventId,
      kind: 'sale_reversed',
      // Taken again: the cost of sales goes back up.
      valueFils: -valueFils,
      businessDay: event.businessDay,
    })
  }
}

const alreadyPosted = async (ctx: Ctx, sourceId: string, kind: 'receipt' | 'return') =>
  (await ctx.tx
    .selectFrom('stock.movement')
    .select('id')
    .where('sourceId', '=', sourceId)
    .where('kind', '=', kind)
    .limit(1)
    .executeTakeFirst()) !== undefined

export async function onGoodsReceived(
  ctx: Ctx,
  event: EventPayload<'purchasing.goods_received'>,
): Promise<void> {
  await ctx.lock(`stock.receipt:${event.receiptId}`)
  if (await alreadyPosted(ctx, event.receiptId, 'receipt')) return
  const moves: Move[] = []
  for (const [i, line] of event.lines.entries()) {
    let batchId: string | null = null
    if (line.batchCode || line.expiresOn) {
      batchId = line.batchId ?? ctx.newId()
      await ctx.tx
        .insertInto('stock.batch')
        .values({
          id: batchId,
          companyId: ctx.companyId,
          branchId: ctx.branch,
          ingredientId: line.ingredientId,
          code: line.batchCode,
          expiresOn: line.expiresOn,
          receivedOn: event.receivedOn,
        })
        .execute()
    }
    moves.push({
      ingredientId: line.ingredientId,
      qty: line.qty,
      kind: 'receipt',
      sourceId: event.receiptId,
      lineKey: String(i),
      batchId,
      valueMicro: (line.valueFils ?? 0) * 10_000,
    })
  }
  await post(ctx, moves, event.receivedOn)
  await noteConsigned(
    ctx,
    event.receiptId,
    event.lines.flatMap((l, i) =>
      l.consigned ? [{ ingredientId: l.ingredientId, qty: l.qty, lineKey: String(i) }] : [],
    ),
  )
}

export async function onBillPosted(ctx: Ctx, event: EventPayload<'purchasing.bill_posted'>): Promise<void> {
  const lines = event.lines.flatMap((l, i) =>
    l.ingredientId && l.qty && l.qty > 0
      ? [
          {
            i,
            ingredientId: l.ingredientId,
            // What came free with it lowers what each unit cost.
            qty: l.qty + (l.freeQty ?? 0),
            billedQty: l.qty,
            consigned: l.consigned ?? false,
            costFils: l.costFils ?? l.netFils,
            receiptId: l.receiptId ?? null,
          },
        ]
      : [],
  )
  if (lines.length === 0) return
  await ctx.lock('stock.prices')
  const seen = await ctx.tx
    .selectFrom('stock.price')
    .select('id')
    .where('sourceId', '=', event.billId)
    .limit(1)
    .executeTakeFirst()
  if (seen) return
  const before = await dishCosts(ctx)
  for (const line of lines) {
    await recordPrice(ctx, {
      ingredientId: line.ingredientId,
      qty: line.qty,
      netFils: line.costFils,
      date: event.date,
      source: 'bill',
      sourceId: event.billId,
      lineKey: String(line.i),
      receiptId: line.receiptId,
      supplierId: event.supplierId,
      supplierName: event.supplierName,
    })
  }
  // Goods of theirs that are now paid for are ours.
  await noteConsigned(
    ctx,
    event.billId,
    lines.flatMap((l) =>
      l.consigned ? [{ ingredientId: l.ingredientId, qty: -l.billedQty, lineKey: String(l.i) }] : [],
    ),
  )
  await recostSales(
    ctx,
    event.billId,
    event.date,
    lines.filter((l) => !l.consigned).map((l) => l.ingredientId),
  )
  await alertPriceRises(ctx, before, event.billId)
  await alertDearBill(
    ctx,
    event.billId,
    lines.map((l) => ({ ingredientId: l.ingredientId, qty: l.qty, netFils: l.costFils })),
  )
  await ctx.live('stock', { branchId: null })
}

/** Remembers what was paid. The goods are already counted in stock. */
export async function recordPrice(
  ctx: Ctx,
  paid: {
    ingredientId: string
    qty: number
    netFils: number
    date: string
    source: 'bill' | 'opening'
    sourceId: string
    lineKey: string
    supplierId: string | null
    supplierName: string | null
    receiptId?: string | null
  },
): Promise<void> {
  await ctx.tx
    .insertInto('stock.price')
    .values({ id: ctx.newId(), companyId: ctx.companyId, ...paid })
    .execute()
  if (await runsCompanyWork(ctx)) await foldAverages(ctx, [paid.ingredientId])
}

/**
 * How much stock the average already speaks for, just before the `fresh` prices are added to it. Every branch counts, as
 * far as its movements have arrived. The exact rule:
 *
 *   what is on the shelves
 * - the part of the fresh bills' deliveries that has already arrived (the bills themselves bring it in)
 * + what an earlier bill put into the average whose delivery has not arrived yet (it is coming, at a known price)
 *
 * The second line uses the quantity that arrived, never more than was billed, so a short or a free delivery does not
 * skew it. A delivery that never arrives counts for 45 days, then no longer.
 */
async function coveredByAverage(
  ctx: Ctx,
  ingredientId: string,
  fresh: readonly { id: string; qty: number; receiptId: string | null }[],
): Promise<number> {
  const since = addDays(localDate(ctx.now), -45)
  const { rows } = await sql<{ receiptId: string; billed: string; arrived: string }>`
    select p.receipt_id, sum(p.qty) as billed,
           coalesce((select sum(m.qty) from stock.movement m
             where m.source_id = p.receipt_id and m.kind = 'receipt' and m.ingredient_id = ${ingredientId}), 0) as arrived
    from stock.price p
    where p.ingredient_id = ${ingredientId} and p.receipt_id is not null and p.date >= ${since}
      and exists (select 1 from stock.averaged a where a.price_id = p.id)
    group by p.receipt_id`.execute(ctx.tx)
  const averaged = new Map(rows.map((r) => [r.receiptId, Number(r.billed)]))
  const onTheWay = rows.reduce((s, r) => s + (Number(r.arrived) === 0 ? Number(r.billed) : 0), 0)

  const freshOf = Map.groupBy(
    fresh.filter((p) => p.receiptId !== null),
    (p) => p.receiptId as string,
  )
  let arriving = 0
  for (const [receiptId, prices] of freshOf) {
    const row = await ctx.tx
      .selectFrom('stock.movement')
      .select((eb) => eb.fn.sum<string>('qty').as('qty'))
      .where('sourceId', '=', receiptId)
      .where('kind', '=', 'receipt')
      .where('ingredientId', '=', ingredientId)
      .executeTakeFirst()
    const left = Math.max(0, Number(row?.qty ?? 0) - (averaged.get(receiptId) ?? 0))
    arriving += Math.min(
      left,
      prices.reduce((s, p) => s + p.qty, 0),
    )
  }
  // Opening stock, and a bill tied to no delivery, are for goods that are on the shelf already.
  const without = fresh.filter((p) => p.receiptId === null).reduce((s, p) => s + p.qty, 0)

  const level = await ctx.tx
    .selectFrom('stock.level')
    .select((eb) => eb.fn.sum<string>('qty').as('qty'))
    .where('ingredientId', '=', ingredientId)
    .executeTakeFirst()
  return Number(level?.qty ?? 0) - arriving - without + onTheWay
}

/**
 * Moves the weighted average by every price that is not in it yet. Only one server does this, so the two sides of a
 * venue never keep different running figures. A venue reads the last value the cloud sent.
 */
async function foldAverages(ctx: Ctx, ingredientIds: readonly string[]): Promise<void> {
  await ctx.lock('stock.prices')
  for (const ingredientId of [...new Set(ingredientIds)].sort()) {
    const fresh = await ctx.tx
      .selectFrom('stock.priceNet as p')
      .select(['p.id', 'p.netFils', 'p.qty', 'p.receiptId'])
      .$narrowType<{ id: string; netFils: number; qty: number }>()
      .where('p.ingredientId', '=', ingredientId)
      .where((eb) =>
        eb.not(
          eb.exists(eb.selectFrom('stock.averaged as a').select('a.id').whereRef('a.priceId', '=', 'p.id')),
        ),
      )
      .orderBy('p.date')
      .orderBy('p.createdAt')
      .orderBy('p.lineKey')
      .execute()
    if (fresh.length === 0) {
      await foldCorrections(ctx, ingredientId)
      continue
    }
    // Their corrections are in the figures just read.
    await markCorrected(
      ctx,
      fresh.map((p) => p.id),
    )
    const old = await ctx.tx
      .selectFrom('stock.average')
      .select('unitCostMicro')
      .where('ingredientId', '=', ingredientId)
      .executeTakeFirst()
    let qty = await coveredByAverage(ctx, ingredientId, fresh)
    let average = old?.unitCostMicro
    for (const price of fresh) {
      const unit = unitCostFrom(price.netFils, price.qty)
      average =
        average === undefined
          ? unit
          : movingAverage({ qty, unitCost: average }, { qty: price.qty, unitCost: unit })
      qty += price.qty
    }
    await ctx.tx
      .insertInto('stock.average')
      .values({
        id: sql<string>`platform.stable_id('stock.average', ${ctx.companyId}::text, ${ingredientId}::text)`,
        companyId: ctx.companyId,
        ingredientId,
        unitCostMicro: average as number,
      })
      .onConflict((c) => c.column('ingredientId').doUpdateSet({ unitCostMicro: average as number }))
      .execute()
    await ctx.tx
      .insertInto('stock.averaged')
      .values(fresh.map((p) => ({ id: ctx.newId(), companyId: ctx.companyId, priceId: p.id })))
      .execute()
    await foldCorrections(ctx, ingredientId)
  }
}

const uncorrected = (ctx: Ctx) =>
  ctx.tx
    .selectFrom('stock.priceCorrection as c')
    .innerJoin('stock.price as p', 'p.id', 'c.priceId')
    .where((eb) =>
      eb.not(
        eb.exists(
          eb.selectFrom('stock.corrected as d').select('d.id').whereRef('d.correctionId', '=', 'c.id'),
        ),
      ),
    )

async function markCorrected(ctx: Ctx, priceIds: readonly string[]): Promise<string[]> {
  const rows = await uncorrected(ctx).select('c.id').where('c.priceId', 'in', priceIds).execute()
  if (rows.length === 0) return []
  await ctx.tx
    .insertInto('stock.corrected')
    .values(rows.map((r) => ({ id: ctx.newId(), companyId: ctx.companyId, correctionId: r.id })))
    .execute()
  return rows.map((r) => r.id)
}

/**
 * Takes a correction of a price that is already in the average out of it again, spread over what is on the shelves, or
 * over the quantity of that price if less of it is left.
 */
async function foldCorrections(ctx: Ctx, ingredientId: string): Promise<void> {
  const rows = await uncorrected(ctx)
    .select(['c.id', 'c.fils', 'c.priceId', 'p.qty'])
    .where('p.ingredientId', '=', ingredientId)
    .execute()
  const old = await ctx.tx
    .selectFrom('stock.average')
    .select('unitCostMicro')
    .where('ingredientId', '=', ingredientId)
    .executeTakeFirst()
  if (rows.length === 0 || !old) return
  const level = await ctx.tx
    .selectFrom('stock.level')
    .select((eb) => eb.fn.sum<string>('qty').as('qty'))
    .where('ingredientId', '=', ingredientId)
    .executeTakeFirst()
  const off = rows.reduce((sum, r) => sum + unitCostFrom(r.fils, Math.max(r.qty, Number(level?.qty ?? 0))), 0)
  await ctx.tx
    .updateTable('stock.average')
    .set({ unitCostMicro: Math.max(0, old.unitCostMicro - off) as typeof old.unitCostMicro })
    .where('ingredientId', '=', ingredientId)
    .execute()
  await markCorrected(
    ctx,
    rows.map((r) => r.priceId),
  )
}

/** Bills entered at a venue reach the cloud as rows. The average is worked out there. */
export async function onPricesArrived(ctx: Ctx, event: EventPayload<'sync.rows_arrived'>): Promise<void> {
  const corrections = event.table === 'stock.price_correction'
  if ((!corrections && event.table !== 'stock.price') || !(await runsCompanyWork(ctx))) return
  const rows = await ctx.tx
    .selectFrom('stock.price as p')
    .select(['p.ingredientId', 'p.sourceId'])
    .where(
      'p.id',
      'in',
      corrections
        ? ctx.tx.selectFrom('stock.priceCorrection').select('priceId').where('id', 'in', event.ids)
        : event.ids,
    )
    .orderBy('p.sourceId')
    .execute()
  const first = rows[0]
  if (!first) return
  await ctx.lock('stock.prices')
  const before = await dishCosts(ctx)
  await foldAverages(
    ctx,
    rows.map((r) => r.ingredientId),
  )
  await alertPriceRises(ctx, before, first.sourceId)
  await ctx.live('stock', { branchId: null })
}

export async function onSupplierCredit(
  ctx: Ctx,
  event: EventPayload<'purchasing.supplier_credit_posted'>,
): Promise<void> {
  await correctPrices(ctx, event)
  if (!event.returned?.length) return
  await ctx.lock(`stock.credit:${event.creditId}`)
  if (await alreadyPosted(ctx, event.creditId, 'return')) return
  const book = await loadBook(ctx)
  await post(
    ctx,
    event.returned.map((r, i) => ({
      ingredientId: r.ingredientId,
      qty: -r.qty,
      kind: 'return' as const,
      sourceId: event.creditId,
      lineKey: String(i),
      unitCost: book.unit(r.ingredientId).cost,
    })),
  )
}

/** A credit that only corrects a price: what was paid for those goods is less. */
async function correctPrices(ctx: Ctx, event: EventPayload<'purchasing.supplier_credit_posted'>) {
  const { billId, creditId, priceCuts = [] } = event
  if (!billId || priceCuts.length === 0) return
  await ctx.lock('stock.prices')
  const done: string[] = []
  for (const cut of priceCuts) {
    const price = await ctx.tx
      .selectFrom('stock.price')
      .select(['id', 'ingredientId'])
      .where('sourceId', '=', billId)
      .where('lineKey', '=', String(cut.billLine))
      .executeTakeFirst()
    if (!price) continue
    await ctx.tx
      .insertInto('stock.priceCorrection')
      .values({
        id: ctx.newId(),
        companyId: ctx.companyId,
        priceId: price.id,
        creditId,
        fils: cut.costFils,
      })
      .onConflict((c) => c.columns(['priceId', 'creditId']).doNothing())
      .execute()
    done.push(price.ingredientId)
  }
  if (await runsCompanyWork(ctx)) await foldAverages(ctx, done)
  await ctx.live('stock', { branchId: null })
}

/** Once a morning: batches that expire within two days and are still on the shelf. */
export async function alertExpiring(ctx: Ctx): Promise<void> {
  const day = await sql<{
    day: string
  }>`select (${ctx.now.toISOString()}::timestamptz at time zone 'Asia/Dubai')::date::text as day`.execute(
    ctx.tx,
  )
  const rows = await ctx.tx
    .selectFrom('stock.batch as b')
    .innerJoin('stock.ingredient as i', 'i.id', 'b.ingredientId')
    .select(['b.id', 'b.branchId', 'b.expiresOn', 'i.name', 'i.nameAr'])
    .where('b.branchId', '=', ctx.branch)
    .where('b.expiresOn', '<=', sql<string>`${day.rows[0]?.day}::date + 2`)
    .where((eb) =>
      eb.exists(
        eb
          .selectFrom('stock.level as l')
          .select('l.id')
          .whereRef('l.batchId', '=', 'b.id')
          .where('l.qty', '>', 0),
      ),
    )
    .execute()
  for (const row of rows) {
    await ctx.notify({
      kind: 'stock.expiring',
      severity: 'warning',
      branchId: row.branchId,
      params: { name: row.name, nameAr: row.nameAr ?? row.name, date: row.expiresOn ?? '' },
      link: '/stock',
      permission: 'stock.manage',
      dedupeKey: `stock.expiring:${row.id}`,
    })
  }
}

/** Goods that were never ours went back: they leave the shelf and change no money. */
export async function onConsignmentReturned(
  ctx: Ctx,
  event: EventPayload<'purchasing.consignment_returned'>,
): Promise<void> {
  await ctx.lock(`stock.receipt:${event.returnId}`)
  if (await alreadyPosted(ctx, event.returnId, 'return')) return
  await post(
    ctx,
    event.lines.map((l, i) => ({
      ingredientId: l.ingredientId,
      qty: -l.qty,
      kind: 'return' as const,
      sourceId: event.returnId,
      lineKey: String(i),
      valueMicro: 0,
    })),
    event.day,
  )
  await noteConsigned(
    ctx,
    event.returnId,
    event.lines.map((l, i) => ({ ingredientId: l.ingredientId, qty: -l.qty, lineKey: String(i) })),
  )
}
