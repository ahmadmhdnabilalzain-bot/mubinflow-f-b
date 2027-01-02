/**
 * A basket that comes again, because the answer to it was lost or the page was loaded anew. Every line in a
 * basket has its own key, so what has arrived is known and is never made or charged a second time.
 */
import type { Ctx } from '../../../../platform/context.ts'
import { conflict } from '../../../../platform/errors.ts'
import type { Visit } from './visit.ts'

/** What of this phone's own lines the venue already has. An order that was given up does not count. */
async function arrived(ctx: Ctx, visit: Visit) {
  if (visit.lineIds.length === 0) return []
  return ctx.tx
    .selectFrom('ordering.orderLine as l')
    .innerJoin('ordering.guestOrder as o', 'o.id', 'l.orderId')
    .select(['l.clientKey', 'l.qty', 'l.state', 'o.number', 'o.payBy', 'o.status'])
    .where('l.id', 'in', visit.lineIds)
    .where('l.clientKey', 'is not', null)
    .where('o.status', '!=', 'cancelled')
    .execute()
}

export async function takenKeys(ctx: Ctx, visit: Visit): Promise<{ key: string; qty: number }[]> {
  const rows = await arrived(ctx, visit)
  const byKey = Map.groupBy(rows, (r) => r.clientKey as string)
  return [...byKey].map(([key, lines]) => ({ key, qty: lines.reduce((sum, l) => sum + l.qty, 0) }))
}

/**
 * The first answer once more, when all of the basket is there already. Nothing when all of it is new. Part of
 * each is refused: the guest looks at what is left before it is sent.
 */
export async function alreadySent(
  ctx: Ctx,
  visit: Visit,
  lines: readonly { key?: string | undefined; qty: number }[],
): Promise<{ orderNumber: number; waiting: boolean; payBy: string | null } | null> {
  const rows = await arrived(ctx, visit)
  const have = new Map((await takenKeys(ctx, visit)).map((t) => [t.key, t.qty]))
  const known = lines.filter((l) => l.key && have.has(l.key))
  if (known.length === 0) return null
  const all = known.length === lines.length && known.every((l) => l.qty <= (have.get(l.key ?? '') ?? 0))
  if (!all) {
    throw conflict('already_sent', 'Part of this has reached us already. Check what is left and send it')
  }
  const first = rows.find((r) => r.clientKey === known[0]?.key)
  if (!first) return null
  return {
    orderNumber: first.number,
    waiting: rows.some((r) => r.number === first.number && r.state === 'pending'),
    payBy: first.status === 'open' && first.payBy ? new Date(first.payBy).toISOString() : null,
  }
}
