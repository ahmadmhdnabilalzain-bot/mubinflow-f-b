import type { Allergen, Channel, OrderingSettings, Packing } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { conflict } from '../../../platform/errors.ts'
import { readSettings } from './settings.ts'
import { allergiesOf, tableIdsOf } from './shared.ts'
import { assertInCharge, type LineRow, lockOrder, type OrderRow, optionsOf, partsOf } from './state.ts'

/** Orders that leave in a bag. A counter sale is often eaten in, so it is not one. */
const LEAVES: readonly string[] = ['takeaway', 'own_delivery', 'aggregator', 'phone', 'web']

/** The kitchen packs, and so may whoever hands food to guests. */
function assertMayPack(ctx: Ctx) {
  if (!ctx.can('ordering.run_kitchen') && !ctx.can('ordering.take_orders'))
    ctx.require('ordering.run_kitchen')
}

const goesInABag = async (ctx: Ctx, order: OrderRow) =>
  !order.practice && LEAVES.includes(order.channel) && (await tableIdsOf(ctx, order.id)).length === 0

const sentLines = async (ctx: Ctx, orderId: string) =>
  (await ctx.tx
    .selectFrom('ordering.orderLine')
    .selectAll()
    .where('orderId', '=', orderId)
    .where('state', '=', 'sent')
    .orderBy('position')
    .execute()) as unknown as LineRow[]

const rowOf = (ctx: Ctx, orderId: string) =>
  ctx.tx.selectFrom('ordering.pack').selectAll().where('orderId', '=', orderId).executeTakeFirst()

async function view(ctx: Ctx, order: OrderRow, settings: OrderingSettings): Promise<Packing> {
  const row = await rowOf(ctx, order.id)
  const checked = new Set((row?.checked ?? []) as string[])
  const detail = (line: LineRow, language: 'name' | 'nameAr') =>
    [
      ...partsOf(line).map((p) => p[language] ?? p.name),
      ...optionsOf(line).map((o) => o[language] ?? o.name),
      line.note,
    ]
      .filter(Boolean)
      .join(' · ')
  const items = (await sentLines(ctx, order.id)).map((line) => ({
    key: line.id,
    name: line.name,
    nameAr: line.nameAr,
    qty: line.qty,
    soldBy: line.soldBy as Packing['items'][number]['soldBy'],
    detail: detail(line, 'name'),
    detailAr: detail(line, 'nameAr'),
    checked: checked.has(line.id),
  }))
  const extras = settings.packExtras.map((e) => ({
    key: `extra:${e.name}`,
    name: e.name,
    nameAr: e.nameAr,
    checked: checked.has(`extra:${e.name}`),
  }))
  return {
    orderId: order.id,
    orderNumber: order.number,
    customerName: order.customerName,
    channel: order.channel as Channel,
    allergies: await allergiesOf(ctx, order),
    items,
    extras,
    bags: row?.bags ?? 1,
    // Something sent after the bag was closed opens it again.
    packed: Boolean(row?.packedAt) && items.every((i) => i.checked),
  }
}

export async function packingOf(ctx: Ctx, orderId: string): Promise<Packing> {
  assertMayPack(ctx)
  return view(ctx, await lockOrder(ctx, orderId), await readSettings(ctx))
}

async function openBag(ctx: Ctx, orderId: string) {
  assertMayPack(ctx)
  await assertInCharge(ctx)
  const order = await lockOrder(ctx, orderId)
  if (!(await goesInABag(ctx, order))) throw conflict('no_bag', 'This order does not leave in a bag')
  await ctx.tx
    .insertInto('ordering.pack')
    .values({
      id: sql<string>`platform.stable_id('ordering.pack', ${ctx.companyId}::text, ${orderId}::text)`,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      orderId,
    })
    .onConflict((c) => c.doNothing())
    .execute()
  return order
}

export async function tickPacking(
  ctx: Ctx,
  orderId: string,
  input: { key: string; checked: boolean },
): Promise<Packing> {
  const order = await openBag(ctx, orderId)
  const row = await rowOf(ctx, orderId)
  const checked = new Set((row?.checked ?? []) as string[])
  if (input.checked) checked.add(input.key)
  else checked.delete(input.key)
  await ctx.tx
    .updateTable('ordering.pack')
    .set({ checked: json([...checked]), ...(input.checked ? {} : { packedAt: null }) })
    .where('orderId', '=', orderId)
    .execute()
  await ctx.live('ordering', { id: orderId })
  return view(ctx, order, await readSettings(ctx))
}

/** Closes the bag, with everything ticked. Asked again, it prints the labels again. */
export async function finishPacking(ctx: Ctx, orderId: string, input: { bags: number }): Promise<Packing> {
  const order = await openBag(ctx, orderId)
  const settings = await readSettings(ctx)
  const now = await view(ctx, order, settings)
  if (now.items.length === 0 || [...now.items, ...now.extras].some((i) => !i.checked)) {
    throw conflict('bag_not_ticked', 'Tick everything before closing the bag')
  }
  const { prints } = await ctx.tx
    .updateTable('ordering.pack')
    .set((eb) => ({
      bags: input.bags,
      packedBy: ctx.actor.name,
      packedAt: ctx.now.toISOString(),
      prints: eb('prints', '+', 1),
    }))
    .where('orderId', '=', orderId)
    .returning('prints')
    .executeTakeFirstOrThrow()
  await ctx.emit('ordering.bag_packed', {
    orderId,
    orderNumber: order.number,
    customerName: order.customerName,
    channel: now.channel,
    bags: input.bags,
    allergens: now.allergies as Allergen[],
    print: prints,
  })
  await ctx.audit('ordering.bag_packed', {
    entity: 'order',
    entityId: orderId,
    details: { number: order.number, bags: input.bags },
  })
  await ctx.live('ordering', { id: orderId })
  return view(ctx, order, settings)
}

/** Whether this order still has to be ticked into its bag, for a branch that asks for that. */
export async function stillToPack(ctx: Ctx, order: OrderRow, settings?: OrderingSettings): Promise<boolean> {
  const rules = settings ?? (await readSettings(ctx))
  if (!rules.packCheck || !(await goesInABag(ctx, order))) return false
  return !(await view(ctx, order, rules)).packed
}

export async function assertPacked(ctx: Ctx, order: OrderRow): Promise<void> {
  if (await stillToPack(ctx, order)) {
    throw conflict('pack_check', 'Tick the bag before it is handed over')
  }
}
