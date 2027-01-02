import type { Order } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { alcoholicItems, singleDrinksHere } from '../../catalog/index.ts'
import { addDiscount, orderView, removeDiscount, setPrice } from '../../ordering/index.ts'
import { minimumSpend, topUpPrice } from '../domain/rules.ts'
import { followBottles } from './bottle-runs.ts'
import { ownDiscountFils } from './follow-sums.ts'
import { followGiven } from './given.ts'
import { readSettings, SETTINGS_KEY } from './shared.ts'

/*
 * What a night puts on a bill has to stay right as the bill changes: entry credit pays for drinks that are
 * still charged for, and a minimum spend top-up is only what is still missing. Both are put right here, in the
 * transaction that changed the order, until money is taken for the part in question.
 */

export const creditReason = (wristband: string) => `Entry credit ${wristband}`
const isCredit = (reason: string) => reason.startsWith('Entry credit ')

const live = (view: Order) => view.lines.filter((l) => l.state === 'sent' || l.state === 'draft')
/** Money fixes what is on a check, except on one that was opened again to be corrected. */
const fixes = (c: Order['checks'][number]) => !c.reopened && (c.paidFils > 0 || c.status === 'paid')
const moneyTaken = (view: Order) => view.checks.some(fixes)

/** What entry credit may still pay for: drinks, less what was already taken off each of them. */
export const drinksFils = (view: Order, without: ReadonlySet<string> = new Set()): number =>
  live(view)
    .filter((l) => l.type === 'drink' || l.type === 'alcohol')
    .filter((l) => !without.has(l.menuItemId ?? ''))
    .reduce((sum, l) => sum + l.grossFils - ownDiscountFils(view, l.id), 0)

/**
 * Alcohol entry credit may not pay for. In Abu Dhabi, where drinks come neither free nor several for one price,
 * a cover charge buys no alcohol until the owner says their licence allows it.
 */
export async function notForCredit(ctx: Ctx, view: Order): Promise<ReadonlySet<string>> {
  const { creditForAlcohol } = await readSettings(ctx)
  if (creditForAlcohol === 'allow') return new Set()
  if (creditForAlcohol === 'unasked' && !(await singleDrinksHere(ctx))) return new Set()
  return alcoholicItems(
    ctx,
    live(view).flatMap((l) => l.menuItemId ?? []),
  )
}

/** Entry credit used on an order and not given back, by wristband, the latest used first. */
export async function creditOnOrder(ctx: Ctx, orderId: string) {
  const rows = await ctx.tx
    .selectFrom('nightlife.creditUse')
    .select(['eventId', 'wristband', 'amountFils'])
    .where('branchId', '=', ctx.branch)
    .where('orderId', '=', orderId)
    .orderBy('at', 'desc')
    .orderBy('id', 'desc')
    .execute()
  const bands = new Map<string, { eventId: string; wristband: string; fils: number }>()
  for (const row of rows) {
    const band = bands.get(row.wristband) ?? { eventId: row.eventId, wristband: row.wristband, fils: 0 }
    band.fils += Number(row.amountFils)
    bands.set(row.wristband, band)
  }
  const used = [...bands.values()].filter((b) => b.fils > 0)
  return { used, totalFils: used.reduce((s, b) => s + b.fils, 0) }
}

async function giveBackCredit(ctx: Ctx, orderId: string, view: Order): Promise<void> {
  const { used, totalFils } = await creditOnOrder(ctx, orderId)
  if (totalFils === 0) return
  const cancelled = view.status === 'cancelled'
  if (!cancelled && (view.status !== 'open' || moneyTaken(view))) return
  const discount = view.discounts.find((d) => d.lineId === null && isCredit(d.reason))
  const covered = cancelled
    ? 0
    : Math.min(discount?.value ?? 0, drinksFils(view, await notForCredit(ctx, view)))
  let back = totalFils - covered
  if (back <= 0) return

  if (!cancelled && discount) {
    if (covered === 0) await removeDiscount(ctx, discount.id)
    else {
      await addDiscount(
        ctx,
        orderId,
        { lineId: null, kind: 'amount', value: covered, reason: discount.reason },
        { paidFor: true },
      )
    }
  }
  for (const band of used) {
    const amountFils = Math.min(back, band.fils)
    if (amountFils === 0) break
    back -= amountFils
    await ctx.lock(`nightlife.credit:${band.wristband}`)
    await ctx.tx
      .insertInto('nightlife.creditUse')
      .values({
        id: ctx.newId(),
        companyId: ctx.companyId,
        branchId: ctx.branch,
        eventId: band.eventId,
        wristband: band.wristband,
        orderId,
        amountFils: -amountFils,
        at: ctx.now.toISOString(),
      })
      .execute()
    await ctx.audit('nightlife.credit_returned', {
      entity: 'order',
      entityId: orderId,
      details: { wristband: band.wristband, amountFils },
    })
    await ctx.live('nightlife', { id: band.eventId ?? undefined })
  }
}

/** The lines a table's minimum spend top-up was charged as, still on the bill. */
export function topUpLines(view: Order, shortfallItemId: string | null) {
  return live(view).filter((l) => l.menuItemId === shortfallItemId)
}

async function followMinimum(ctx: Ctx, orderId: string): Promise<void> {
  const booking = await ctx.tx
    .selectFrom('nightlife.vipBooking')
    .select(['id', 'eventId', 'minSpendFils'])
    .where('orderId', '=', orderId)
    .where('branchId', '=', ctx.branch)
    // Closed too: a paid bill that is opened again is corrected, and the top-up with it.
    .where('status', 'in', ['seated', 'closed'])
    .where('shortfall', '=', 'charged')
    .forUpdate()
    .executeTakeFirst()
  if (!booking) return
  const { shortfallItemId } = await readSettings(ctx)
  let view = await orderView(ctx, orderId)
  if (view.status !== 'open') return
  if (topUpLines(view, shortfallItemId).length === 0) {
    // Taken off by a manager: it is owed again and can be charged again.
    await ctx.tx
      .updateTable('nightlife.vipBooking')
      .set({ shortfall: 'none' })
      .where('id', '=', booking.id)
      .execute()
    await ctx.live('nightlife', { id: booking.eventId ?? undefined })
    return
  }
  // Entry credit was paid for at the door, so it counts as spent.
  const target = booking.minSpendFils - (await creditOnOrder(ctx, orderId)).totalFils
  // A discount on all of it can need a second look; three are plenty.
  for (let round = 0; round < 3; round++) {
    const [line, ...others] = topUpLines(view, shortfallItemId)
    // A top-up a manager discounted themselves is left as they made it.
    if (!line || view.discounts.some((d) => d.lineId === line.id || d.kind === 'free')) return
    const lineFils = live(view).reduce((s, l) => s + l.amountFils, 0)
    const price = topUpPrice(line.unitPriceFils, target, view.totals.totalFils, lineFils)
    const extra = others.filter((l) => l.unitPriceFils > 0)
    const over = view.totals.totalFils - target
    const close = price === line.unitPriceFils || (over >= 0 && over <= 1)
    if (close && extra.length === 0) return
    const taken = view.checks.filter(fixes).flatMap((c) => c.lines.map((l) => l.lineId))
    if ([line, ...extra].some((l) => taken.includes(l.id))) return
    const reason = 'Minimum spend: follows what was ordered'
    for (const other of extra) await setPrice(ctx, other.id, { unitPriceFils: 0, reason })
    if (price !== line.unitPriceFils) await setPrice(ctx, line.id, { unitPriceFils: price, reason })
    view = await orderView(ctx, orderId)
  }
}

/** Runs after anything on an order changed. Credit first: the minimum counts it. */
export async function followOrder(ctx: Ctx, orderId: string): Promise<void> {
  // Every change to every order comes here, most of them in venues with no night at all: ask little of those.
  const { ours, packages } = await ctx.tx
    .selectNoFrom((eb) => [
      // Asked in the same question: a venue that sells bottle service has its packages carried out.
      eb
        .exists(
          eb
            .selectFrom('platform.setting')
            .select('id')
            .where('key', '=', SETTINGS_KEY)
            .where(sql<boolean>`value -> 'packageItemIds' <> '[]'::jsonb`),
        )
        .as('packages'),
      eb
        .or([
          eb.exists(eb.selectFrom('nightlife.creditUse').select('id').where('orderId', '=', orderId)),
          eb.exists(
            eb
              .selectFrom('nightlife.vipBooking')
              .select('id')
              .where('orderId', '=', orderId)
              // A top-up follows its bill; a seated party's minimum also follows it to another table.
              .where((b) => b.or([b('shortfall', '=', 'charged'), b('status', '=', 'seated')])),
          ),
          // A discount on the whole bill is worth more as more is ordered.
          eb.exists(
            eb
              .selectFrom('nightlife.comp')
              .select('id')
              .where('orderId', '=', orderId)
              .where('kind', '=', 'discount'),
          ),
        ])
        .as('ours'),
    ])
    .executeTakeFirstOrThrow()
  if (packages) await followBottles(ctx, orderId)
  if (!ours) return
  await followTable(ctx, orderId)
  await followGiven(ctx, orderId, () => orderView(ctx, orderId))
  await giveBackCredit(ctx, orderId, await orderView(ctx, orderId))
  await followMinimum(ctx, orderId)
}

/** The party changed tables: their minimum goes with them, never lowered, and the table they left is free again. */
async function followTable(ctx: Ctx, orderId: string): Promise<void> {
  const booking = await ctx.tx
    .selectFrom('nightlife.vipBooking')
    .select(['id', 'eventId', 'tableId', 'covers', 'minSpendFils'])
    .where('orderId', '=', orderId)
    .where('status', '=', 'seated')
    .executeTakeFirst()
  if (!booking) return
  const { tableIds } = await orderView(ctx, orderId)
  const [first] = tableIds
  if (!first || (booking.tableId !== null && tableIds.includes(booking.tableId))) return
  const { eventId } = booking
  // A booking with a minimum on an evening without a night has no table prices: it only changes tables.
  if (!eventId) {
    await ctx.tx
      .updateTable('nightlife.vipBooking')
      .set({ tableId: first })
      .where('id', '=', booking.id)
      .execute()
    return
  }
  const prices = await ctx.tx
    .selectFrom('nightlife.tablePrice')
    .select(['tableId', 'minSpendFils', 'perPerson'])
    .where('eventId', '=', eventId)
    .where('tableId', 'in', tableIds)
    .execute()
  const target = prices[0]?.tableId ?? first
  await ctx.lock(`nightlife.table:${eventId}:${target}`)
  // Another party holds that table: this one keeps its own record rather than taking theirs over.
  const held = await ctx.tx
    .selectFrom('nightlife.vipBooking')
    .select('id')
    .where('eventId', '=', eventId)
    .where('tableId', '=', target)
    .where('status', 'in', ['booked', 'seated'])
    .executeTakeFirst()
  if (held) return
  const price = prices.find((p) => p.tableId === target)
  await ctx.tx
    .updateTable('nightlife.vipBooking')
    .set({
      tableId: target,
      minSpendFils: Math.max(booking.minSpendFils, price ? minimumSpend(price, booking.covers) : 0),
    })
    .where('id', '=', booking.id)
    .execute()
  await ctx.live('nightlife', { id: eventId })
}
