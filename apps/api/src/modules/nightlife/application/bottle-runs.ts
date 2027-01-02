import type { BottleRun, NightReport, Order, OrderLine } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { barcodeOfItem } from '../../catalog/index.ts'
import { isPractising, orderView } from '../../ordering/index.ts'
import { readSettings, tradingDay } from './shared.ts'

/*
 * A bottle sold as bottle service is followed from the bar to the table: who took it, scanning it where it has a
 * barcode, and who put it down. What was sold and did not arrive is in the night's figures.
 */

/**
 * Starts a run for each package sent on this order that has none, whichever button it came from: bottle service, "the
 * same again", or the order's own screen. Somebody has to carry it out, so the floor is told where, and what.
 */
export async function followBottles(ctx: Ctx, orderId: string): Promise<void> {
  const { packageItemIds } = await readSettings(ctx)
  if (packageItemIds.length === 0 || (await isPractising(ctx))) return
  const view = await orderView(ctx, orderId)
  const packages = view.lines.filter((l) => l.state === 'sent' && packageItemIds.includes(l.menuItemId ?? ''))
  for (const line of packages) {
    if (!(await startRun(ctx, orderId, line))) continue
    await ctx.notify({
      kind: 'nightlife.bottle',
      permission: 'nightlife.floor',
      params: { name: placeOf(view), item: line.name },
      link: `/pos/order/${orderId}`,
      dedupeKey: `nightlife.bottle:${line.id}`,
    })
    await ctx.live('nightlife')
  }
}

/** False where this line is already followed. */
async function startRun(ctx: Ctx, orderId: string, line: OrderLine): Promise<boolean> {
  const started = await ctx.tx
    .insertInto('nightlife.bottleRun')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      businessDate: await tradingDay(ctx),
      orderId,
      lineId: line.id,
      itemName: line.name,
      itemNameAr: line.nameAr,
      madeAt: ctx.now.toISOString(),
    })
    .onConflict((c) => c.columns(['companyId', 'lineId']).doNothing())
    .returning('id')
    .executeTakeFirst()
  return started !== undefined
}

const runs = (ctx: Ctx) =>
  ctx.tx.selectFrom('nightlife.bottleRun').selectAll().where('branchId', '=', ctx.branch)

const placeOf = (order: Order) => order.tableNames.join(', ') || order.customerName || `#${order.number}`
const onBill = (line: OrderLine | undefined) => line?.state === 'sent' || line?.state === 'draft'

/** The barcodes that stand for a package: its own, and those of what was chosen inside it. */
async function codesOf(ctx: Ctx, line: OrderLine): Promise<string[]> {
  const codes: string[] = []
  for (const id of [line.menuItemId, ...line.parts.map((p) => p.menuItemId)]) {
    const code = await barcodeOfItem(ctx, id)
    if (code) codes.push(code)
  }
  return codes
}

export async function bottleRuns(ctx: Ctx): Promise<BottleRun[]> {
  const rows = await runs(ctx)
    .where('businessDate', '=', await tradingDay(ctx))
    .where('state', '<>', 'delivered')
    .orderBy('madeAt')
    .execute()
  const list: BottleRun[] = []
  for (const row of rows) {
    const order = await orderView(ctx, row.orderId)
    const line = order.lines.find((l) => l.id === row.lineId)
    // Taken off the bill: nobody is to carry it out any more.
    if (!line || !onBill(line)) continue
    list.push({
      id: row.id,
      item: row.itemName,
      itemAr: row.itemNameAr,
      where: placeOf(order),
      state: row.state as BottleRun['state'],
      needsCode: (await codesOf(ctx, line)).length > 0,
      takenBy: row.takenByName,
    })
  }
  return list
}

async function lockRun(ctx: Ctx, id: string) {
  const row = await runs(ctx).where('id', '=', id).forUpdate().executeTakeFirst()
  if (!row) throw notFound('Bottle')
  return row
}

export async function takeBottle(ctx: Ctx, id: string, code: string | undefined): Promise<void> {
  const run = await lockRun(ctx, id)
  if (run.state !== 'waiting') return
  const line = (await orderView(ctx, run.orderId)).lines.find((l) => l.id === run.lineId)
  if (!line || !onBill(line)) throw conflict('off_bill', 'This is no longer on the bill')
  const codes = await codesOf(ctx, line)
  if (codes.length > 0) {
    if (!code) throw invalid('scan_needed', 'Scan the bottle')
    if (!codes.includes(code)) throw invalid('wrong_bottle', 'This is not the bottle that was sold')
  }
  await ctx.tx
    .updateTable('nightlife.bottleRun')
    .set({ state: 'taken', takenAt: ctx.now.toISOString(), takenByName: ctx.actor.name })
    .where('id', '=', id)
    .execute()
  await ctx.live('nightlife')
}

export async function deliverBottle(ctx: Ctx, id: string): Promise<void> {
  const run = await lockRun(ctx, id)
  if (run.state === 'delivered') return
  if (run.state !== 'taken') throw conflict('not_taken', 'It has not left the bar yet')
  await ctx.tx
    .updateTable('nightlife.bottleRun')
    .set({ state: 'delivered', deliveredAt: ctx.now.toISOString(), deliveredByName: ctx.actor.name })
    .where('id', '=', id)
    .execute()
  await ctx.live('nightlife')
}

export async function bottlesOfNight(ctx: Ctx, day: string): Promise<NightReport['bottles']> {
  const rows = await runs(ctx).where('businessDate', '=', day).orderBy('madeAt').execute()
  let sold = 0
  let delivered = 0
  const missing: NightReport['bottles']['missing'] = []
  for (const row of rows) {
    const order = await orderView(ctx, row.orderId)
    const line = order.lines.find((l) => l.id === row.lineId)
    const offBill = !onBill(line)
    // Taken off before anybody moved it: it never left the bar.
    if (offBill && row.state === 'waiting') continue
    // Two of one package on a line are two bottles, carried out together.
    const count = line ? Math.max(1, Math.round(line.qty / 1000)) : 1
    if (!offBill) sold += count
    if (!offBill && row.state === 'delivered') {
      delivered += count
      continue
    }
    missing.push({
      item: row.itemName,
      itemAr: row.itemNameAr,
      where: placeOf(order),
      state: row.state as BottleRun['state'],
      takenBy: row.takenByName,
      offBill,
    })
  }
  return { sold, delivered, missing }
}
