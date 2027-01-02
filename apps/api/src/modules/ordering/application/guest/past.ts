import type { Ctx } from '../../../../platform/context.ts'
import { type PastLine, type PastVisit, usualOf } from '../../domain/usual.ts'
import { optionsOf, partsOf } from '../state.ts'

/** Channels where one person orders for themselves. */
const ALONE = new Set(['web', 'takeaway', 'phone', 'own_delivery'])

/** How far back "usual" looks. */
const VISITS = 10

const wanted = (list: { optionId: string | null; qty: number }[]) =>
  list.flatMap((o) => (o.optionId ? [{ optionId: o.optionId, qty: o.qty }] : []))

/**
 * What this guest had before. A dish counts as theirs when their own phone sent it, or when nobody else was eating:
 * a pick-up, or a table of one. The food of a table of friends is not one person's habit.
 */
export async function guestTaste(ctx: Ctx, guestId: string) {
  return usualOf((await pastVisits(ctx, guestId)).map((v) => v.lines))
}

/** Their visits with what was theirs on each, newest first. */
export async function pastVisits(
  ctx: Ctx,
  guestId: string,
): Promise<{ orderId: string; lines: PastVisit }[]> {
  const orders = await ctx.tx
    .selectFrom('ordering.guestOrder')
    .select(['id', 'covers', 'channel'])
    .where('guestId', '=', guestId)
    .where('status', '=', 'closed')
    .where('practice', '=', false)
    .orderBy('openedAt', 'desc')
    .limit(VISITS)
    .execute()
  if (orders.length === 0) return []
  const ids = orders.map((o) => o.id)
  const lines = await ctx.tx
    .selectFrom('ordering.orderLine')
    .selectAll()
    .where('orderId', 'in', ids)
    .where('state', '=', 'sent')
    .where('soldBy', '=', 'portion')
    .where('itemType', '!=', 'service')
    .orderBy('position')
    .execute()
  const phones = await ctx.tx
    .selectFrom('ordering.guestVisit')
    .select(['orderId', 'lineIds'])
    .where('guestId', '=', guestId)
    .where('orderId', 'in', ids)
    .execute()

  return orders.flatMap((order) => {
    const own = new Set(phones.filter((p) => p.orderId === order.id).flatMap((p) => p.lineIds))
    const alone = ALONE.has(order.channel) || order.covers === 1
    const visit: PastLine[] = lines
      .filter((l) => l.orderId === order.id && (own.size > 0 ? own.has(l.id) : alone))
      .map((l) => ({
        menuItemId: l.menuItemId,
        qty: Math.min(20_000, Math.max(1_000, Math.round(l.qty / 1_000) * 1_000)),
        options: wanted(optionsOf(l)),
        choices: partsOf(l).map((p) => ({
          stepId: p.stepId,
          menuItemId: p.menuItemId,
          options: wanted(p.options),
        })),
      }))
    return visit.length ? [{ orderId: order.id, lines: visit }] : []
  })
}
