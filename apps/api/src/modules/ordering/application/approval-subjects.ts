/** What a manager is asked about, read from the order itself: the dish and the money at stake. */
import { roundDiv } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import type { Subject } from '../../identity/index.ts'

const LINE = /^\/ordering\/lines\/([0-9a-f-]{36})\/(cancel|price)$/
const ORDER = /^\/ordering\/orders\/([0-9a-f-]{36})\/(cancel|discounts)$/

async function lineSubject(ctx: Ctx, lineId: string, qty: unknown): Promise<Subject | null> {
  const line = await ctx.tx
    .selectFrom('ordering.orderLine')
    .select(['name', 'nameAr', 'qty', 'grossFils'])
    .where('id', '=', lineId)
    .executeTakeFirst()
  if (!line) return null
  // Part of a line is worth that part of it.
  const asked = typeof qty === 'number' && qty > 0 && qty < line.qty ? qty : line.qty
  const amountFils = Number(roundDiv(BigInt(line.grossFils) * BigInt(asked), BigInt(line.qty)))
  return { name: line.name, nameAr: line.nameAr, amountFils }
}

async function orderSubject(ctx: Ctx, orderId: string): Promise<Subject | null> {
  const order = await ctx.tx
    .selectFrom('ordering.guestOrder as o')
    .leftJoin('ordering.orderLine as l', (join) =>
      join.onRef('l.orderId', '=', 'o.id').on('l.state', 'in', ['draft', 'pending', 'sent']),
    )
    .select(['o.number', (eb) => eb.fn.sum<number>('l.grossFils').as('grossFils')])
    .where('o.id', '=', orderId)
    .groupBy('o.number')
    .executeTakeFirst()
  if (!order) return null
  const name = `#${order.number}`
  return { name, nameAr: name, amountFils: Number(order.grossFils ?? 0) }
}

export async function approvalSubject(
  ctx: Ctx,
  action: { path: string; body?: unknown },
): Promise<Subject | null> {
  const body = (action.body ?? {}) as { qty?: unknown; lineId?: unknown }
  const [, lineId] = LINE.exec(action.path) ?? []
  if (lineId) return lineSubject(ctx, lineId, body.qty)
  const [, orderId] = ORDER.exec(action.path) ?? []
  if (!orderId) return null
  // A discount on one line is about that dish.
  return typeof body.lineId === 'string' ? lineSubject(ctx, body.lineId, null) : orderSubject(ctx, orderId)
}
