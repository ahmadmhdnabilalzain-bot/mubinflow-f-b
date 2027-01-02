import type { PreOrder } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'

/**
 * Orders by phone or web that are wanted on a day from `from` on. One still waiting for its payment is not work yet.
 */
export async function preOrders(ctx: Ctx, from: string): Promise<PreOrder[]> {
  const orders = await ctx.tx
    .selectFrom('ordering.guestOrder')
    .select(['id', 'number', 'customerName', 'phone', 'dueAt', 'note'])
    .where('branchId', '=', ctx.branch)
    .where('status', '<>', 'cancelled')
    .where('channel', 'in', ['web', 'phone', 'kiosk'])
    .where('payBy', 'is', null)
    .where('dueAt', '>=', new Date(`${from}T00:00:00+04:00`).toISOString())
    .orderBy('dueAt')
    .limit(200)
    .execute()
  if (orders.length === 0) return []
  const lines = await ctx.tx
    .selectFrom('ordering.orderLine')
    .select(['orderId', 'menuItemId', 'name', 'nameAr', 'qty', 'soldBy', 'note'])
    .where(
      'orderId',
      'in',
      orders.map((o) => o.id),
    )
    .where('state', 'not in', ['removed', 'cancelled'])
    .orderBy('position')
    .execute()
  return orders.flatMap((o) => {
    const own = lines.filter((l) => l.orderId === o.id)
    // A delivery fee on its own is nothing to make.
    const made = own.flatMap((l) =>
      l.menuItemId && l.soldBy !== 'open'
        ? [
            {
              menuItemId: l.menuItemId,
              name: l.name,
              nameAr: l.nameAr,
              qty: l.qty,
              byWeight: l.soldBy === 'weight',
              options: [],
            },
          ]
        : [],
    )
    if (made.length === 0 || !o.dueAt) return []
    const notes = [o.note, ...own.map((l) => l.note)].filter(Boolean).join(' · ')
    return [
      {
        orderId: o.id,
        number: o.number,
        name: o.customerName,
        phone: o.phone,
        dueAt: new Date(o.dueAt).toISOString(),
        note: notes || null,
        lines: made,
      },
    ]
  })
}
