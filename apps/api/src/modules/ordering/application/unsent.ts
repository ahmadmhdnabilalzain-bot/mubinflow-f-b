import type { LostDevice, OrderLineInput, TakenBasket, Unsent, UnsentInput } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { notFound } from '../../../platform/errors.ts'

/** A device says what it holds for an order and has not sent. None: the note goes. */
export async function noteUnsent(ctx: Ctx, orderId: string, input: UnsentInput): Promise<void> {
  const order = await ctx.tx
    .selectFrom('ordering.guestOrder')
    .select('status')
    .where('id', '=', orderId)
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()
  if (!order) throw notFound('Order')

  if (input.items === 0 || order.status !== 'open') {
    const gone = await ctx.tx
      .deleteFrom('ordering.unsentBasket')
      .where('orderId', '=', orderId)
      .where('holder', '=', input.holder)
      .returning('id')
      .executeTakeFirst()
    if (gone) await ctx.live('ordering', { id: orderId })
    return
  }
  const values = valuesOf(ctx, input)
  await ctx.tx
    .insertInto('ordering.unsentBasket')
    .values({ ...keyOf(ctx, input), orderId, ...values })
    .onConflict((c) => c.columns(['orderId', 'holder']).doUpdateSet(values))
    .execute()
  await ctx.live('ordering', { id: orderId })
}

/** The same for the counter screen, where there is no order yet. */
export async function noteCounterUnsent(ctx: Ctx, input: UnsentInput): Promise<void> {
  const mine = () =>
    ctx.tx
      .deleteFrom('ordering.unsentBasket')
      .where('branchId', '=', ctx.branch)
      .where('orderId', 'is', null)
      .where('holder', '=', input.holder)
  await mine().execute()
  if (input.items > 0) {
    await ctx.tx
      .insertInto('ordering.unsentBasket')
      .values({ ...keyOf(ctx, input), orderId: null, ...valuesOf(ctx, input) })
      .onConflict((c) => c.doNothing())
      .execute()
  }
  await ctx.live('ordering')
}

const keyOf = (ctx: Ctx, input: UnsentInput) => ({
  id: ctx.newId(),
  companyId: ctx.companyId,
  branchId: ctx.branch,
  holder: input.holder,
})

const valuesOf = (ctx: Ctx, input: UnsentInput) => ({
  holderName: ctx.actor.name,
  items: input.items,
  notedAt: ctx.now.toISOString(),
  deviceId: ctx.actor.deviceId,
  lines: input.lines ? json(input.lines) : null,
})

/** What devices hold for these orders, by order. */
export async function unsentOf(ctx: Ctx, orderIds: readonly string[]): Promise<Map<string, Unsent[]>> {
  const rows = orderIds.length
    ? await ctx.tx
        .selectFrom('ordering.unsentBasket')
        .selectAll()
        .where('orderId', 'in', orderIds)
        .orderBy('notedAt')
        .execute()
    : []
  const byOrder = new Map<string, Unsent[]>()
  for (const r of rows) {
    if (!r.orderId) continue
    const list = byOrder.get(r.orderId) ?? []
    list.push({ holder: r.holder, by: r.holderName, items: r.items, at: r.notedAt })
    byOrder.set(r.orderId, list)
  }
  return byOrder
}

/** Baskets of open orders and counter sales, typed on paired devices, that can be carried on elsewhere. */
const held = (ctx: Ctx) =>
  ctx.tx
    .selectFrom('ordering.unsentBasket as u')
    .leftJoin('ordering.guestOrder as o', 'o.id', 'u.orderId')
    .where('u.branchId', '=', ctx.branch)
    .where((eb) => eb.or([eb('u.orderId', 'is', null), eb('o.status', '=', 'open')]))
    .where('u.deviceId', 'is not', null)
    .where('u.lines', 'is not', null)

export async function unsentByDevice(ctx: Ctx): Promise<LostDevice[]> {
  const rows = await held(ctx).select(['u.deviceId', 'u.items']).execute()
  const byDevice = new Map<string, LostDevice>()
  for (const row of rows) {
    const deviceId = row.deviceId as string
    const sum = byDevice.get(deviceId) ?? { deviceId, orders: 0, items: 0 }
    byDevice.set(deviceId, { deviceId, orders: sum.orders + 1, items: sum.items + row.items })
  }
  return [...byDevice.values()]
}

/**
 * Gives this browser the baskets of a device that broke. The taps keep their ids, so that a device that comes back
 * after all cannot put the same items on the order twice.
 */
export async function takeOverUnsent(
  ctx: Ctx,
  input: { deviceId: string; holder: string },
): Promise<TakenBasket[]> {
  await ctx.lock('ordering.unsent_take_over')
  const rows = await held(ctx)
    .select(['u.id', 'u.orderId', 'u.lines'])
    .where('u.deviceId', '=', input.deviceId)
    .where('u.holder', '!=', input.holder)
    .execute()
  const taken: TakenBasket[] = []
  for (const row of rows) {
    const lines = row.lines as OrderLineInput[]
    taken.push({ orderId: row.orderId, lines })
    // What this browser noted for the order before is put right by its next note.
    await ctx.tx
      .deleteFrom('ordering.unsentBasket')
      .where('branchId', '=', ctx.branch)
      .where('orderId', row.orderId ? '=' : 'is', row.orderId)
      .where('holder', '=', input.holder)
      .execute()
    await ctx.tx
      .updateTable('ordering.unsentBasket')
      .set({ holder: input.holder, holderName: ctx.actor.name, deviceId: ctx.actor.deviceId })
      .where('id', '=', row.id)
      .execute()
    await ctx.live('ordering', row.orderId ? { id: row.orderId } : undefined)
  }
  if (taken.length) {
    await ctx.audit('ordering.baskets_taken_over', {
      entity: 'device',
      entityId: input.deviceId,
      details: { orders: taken.length },
    })
  }
  return taken
}
