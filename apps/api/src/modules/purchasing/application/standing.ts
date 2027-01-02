import type { StandingOrder } from '@mubinflow/contracts'
import { addDays, localDate } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { notFound } from '../../../platform/errors.ts'
import { ingredientIndex } from '../../stock/index.ts'
import { createOrder } from './orders.ts'

interface Line {
  ingredientId: string
  ingredientName: string
  ingredientNameAr: string | null
  packName: string
  packQty: number
  packs: number
  priceFils: number
}

/** Remembers what an order asked for, to ask for it again on these days. Repeating it again changes the days. */
export async function repeatOrder(ctx: Ctx, orderId: string, weekdays: readonly number[]) {
  const order = await ctx.tx
    .selectFrom('purchasing.order')
    .select(['supplierId', 'note'])
    .where('id', '=', orderId)
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()
  if (!order) throw notFound('Order')
  const lines = await ctx.tx
    .selectFrom('purchasing.orderLine')
    .select([
      'ingredientId',
      'ingredientName',
      'ingredientNameAr',
      'packName',
      'packQty',
      'packs',
      'priceFils',
    ])
    .where('orderId', '=', orderId)
    .orderBy('position')
    .execute()
  const values = {
    weekdays: [...new Set(weekdays)].sort(),
    lines: json(lines),
    note: order.note,
    active: true,
  }
  await ctx.tx
    .insertInto('purchasing.standingOrder')
    .values({
      id: sql<string>`platform.stable_id('purchasing.standing_order', ${ctx.companyId}::text, ${orderId}::text)`,
      companyId: ctx.companyId,
      createdAt: ctx.now.toISOString(),
      branchId: ctx.branch,
      supplierId: order.supplierId,
      ...values,
    })
    .onConflict((c) => c.column('id').doUpdateSet(values))
    .execute()
  await ctx.audit('purchasing.order_repeats', { entity: 'order', entityId: orderId, details: { weekdays } })
  await ctx.live('purchasing')
  return { ok: true as const }
}

const standingOf = (ctx: Ctx) =>
  ctx.tx
    .selectFrom('purchasing.standingOrder as o')
    .innerJoin('purchasing.supplier as s', 's.id', 'o.supplierId')
    .select([
      'o.id',
      'o.supplierId',
      's.name as supplierName',
      's.nameAr as supplierNameAr',
      's.status as supplierStatus',
      's.leadDays',
      'o.weekdays',
      'o.lines',
      'o.note',
      'o.lastMadeOn',
    ])
    .where('o.branchId', '=', ctx.branch)
    .where('o.active', '=', true)
    .orderBy('s.name')
    .orderBy('o.createdAt')

export async function standingOrders(ctx: Ctx): Promise<StandingOrder[]> {
  return (await standingOf(ctx).execute()).map((o) => ({
    id: o.id,
    supplierId: o.supplierId,
    supplierName: o.supplierName,
    supplierNameAr: o.supplierNameAr,
    weekdays: o.weekdays,
    lines: o.lines as unknown as Line[],
  }))
}

export async function stopStandingOrder(ctx: Ctx, id: string) {
  const row = await ctx.tx
    .updateTable('purchasing.standingOrder')
    .set({ active: false })
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .returning('id')
    .executeTakeFirst()
  if (!row) throw notFound('Standing order')
  await ctx.audit('purchasing.order_repeat_stopped', { entity: 'standing_order', entityId: id })
  await ctx.live('purchasing')
  return { ok: true as const }
}

/** Early each morning: makes today's standing orders. A person still sends them. */
export async function makeStandingOrders(ctx: Ctx): Promise<void> {
  const day = localDate(ctx.now)
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay()
  await ctx.lock(`purchasing.standing:${ctx.branch}`)
  const due = (await standingOf(ctx).execute()).filter(
    (o) => o.weekdays.includes(weekday) && o.lastMadeOn !== day && o.supplierStatus === 'active',
  )
  for (const standing of due) {
    const lines = standing.lines as unknown as Line[]
    const active = new Set(
      (
        await ingredientIndex(
          ctx,
          lines.map((l) => l.ingredientId),
        )
      )
        .filter((i) => i.status === 'active')
        .map((i) => i.id),
    )
    // The supplier's price of today, where the list has one for this pack.
    const prices = await ctx.tx
      .selectFrom('purchasing.price')
      .distinctOn(['ingredientId', 'packName'])
      .select(['ingredientId', 'packName', 'packQty', 'priceFils'])
      .where('supplierId', '=', standing.supplierId)
      .orderBy('ingredientId')
      .orderBy('packName')
      .orderBy('recordedAt', 'desc')
      .execute()
    const now = lines
      .filter((l) => active.has(l.ingredientId))
      .map(({ ingredientId, packName, packQty, packs, priceFils }) => {
        const price = prices.find((p) => p.ingredientId === ingredientId && p.packName === packName)
        return {
          ingredientId,
          packName,
          packQty: price?.packQty ?? packQty,
          packs,
          priceFils: price?.priceFils ?? priceFils,
        }
      })
    await ctx.tx
      .updateTable('purchasing.standingOrder')
      .set({ lastMadeOn: day })
      .where('id', '=', standing.id)
      .execute()
    if (now.length === 0) continue
    const order = await createOrder(
      ctx,
      {
        supplierId: standing.supplierId,
        expectedOn: addDays(day, standing.leadDays),
        note: standing.note,
        lines: now,
      },
      // Nobody is there to be the manager: above the approval amount it waits for one.
      { unattended: true },
    )
    // One that waits for approval has told the managers already.
    if (order.status !== 'approved') continue
    await ctx.notify({
      kind: 'purchasing.standing_made',
      params: { number: order.number, supplier: standing.supplierName },
      link: '/purchasing/orders',
      permission: 'purchasing.order',
      dedupeKey: `purchasing.standing:${order.id}`,
    })
  }
}
