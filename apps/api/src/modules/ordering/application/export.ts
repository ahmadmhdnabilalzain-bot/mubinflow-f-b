import type { Ctx } from '../../../platform/context.ts'
import { dueBy } from '../domain/kitchen.ts'
import { readSettings } from './settings.ts'
import { loadState, sumTotals } from './state.ts'

/** What is going on in this branch right now. */
export async function openOrders(ctx: Ctx): Promise<{ tables: number; orders: number; openFils: number }> {
  const orders = await ctx.tx
    .selectFrom('ordering.guestOrder')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('status', '=', 'open')
    .where('practice', '=', false)
    .execute()
  const tables = await ctx.tx
    .selectFrom('ordering.orderTable')
    .select((eb) => eb.fn.count<string>('tableId').distinct().as('n'))
    .where('branchId', '=', ctx.branch)
    .where('releasedAt', 'is', null)
    .where('orderId', 'in', orders.map((o) => o.id).concat(ctx.newId()))
    .executeTakeFirstOrThrow()
  let openFils = 0
  for (const order of orders) {
    const state = await loadState(ctx, order)
    openFils += sumTotals(state.checks.filter((c) => c.row.status === 'open')).totalFils
  }
  return { tables: Number(tables.n), orders: orders.length, openFils }
}

/** Tickets the kitchen should have finished by now, with graceMinutes to spare. */
export async function lateTickets(ctx: Ctx, graceMinutes: number): Promise<{ id: string; dueBy: string }[]> {
  const { lateAfterMinutes } = await readSettings(ctx)
  const tickets = await ctx.tx
    .selectFrom('ordering.ticket')
    .select(['id', 'firedAt', 'prepMinutes'])
    .where('branchId', '=', ctx.branch)
    .where('orderId', 'not in', (eb) =>
      eb.selectFrom('ordering.guestOrder').select('id').where('practice', '=', true),
    )
    .where('state', 'in', ['new', 'preparing'])
    .where('firedAt', 'is not', null)
    .execute()
  const limit = ctx.now.getTime() - graceMinutes * 60_000
  return tickets.flatMap((t) => {
    const due = dueBy(t.firedAt as string, t.prepMinutes, lateAfterMinutes)
    return Date.parse(due) < limit ? [{ id: t.id, dueBy: due }] : []
  })
}

/** Guests served at tables in this branch, by business day. Counter sales carry no number of guests. */
export async function coversByDay(ctx: Ctx, since: string): Promise<Map<string, number>> {
  const rows = await ctx.tx
    .selectFrom('ordering.guestOrder')
    .select((eb) => ['businessDay', eb.fn.sum<string>('covers').as('covers')])
    .where('branchId', '=', ctx.branch)
    .where('businessDay', '>=', since)
    .where('status', '!=', 'cancelled')
    .where('practice', '=', false)
    .groupBy('businessDay')
    .execute()
  return new Map(rows.map((r) => [r.businessDay, Number(r.covers ?? 0)]))
}
