import type { Ctx } from '../../../platform/context.ts'
import { dueBy } from '../domain/kitchen.ts'
import { readSettings } from './settings.ts'
import { loadState, loadStates, sumTotals } from './state.ts'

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

const KITCHEN_SHOWS_MS = 18 * 3_600_000

/** Tickets the kitchen should have finished by now, with graceMinutes to spare. */
export async function lateTickets(ctx: Ctx, graceMinutes: number): Promise<{ id: string; dueBy: string }[]> {
  const { lateAfterMinutes } = await readSettings(ctx)
  const tickets = await ctx.tx
    .selectFrom('ordering.ticket')
    .select(['id', 'firedAt', 'prepMinutes'])
    .where('branchId', '=', ctx.branch)
    .where('orderId', 'not in', (eb) =>
      eb
        .selectFrom('ordering.guestOrder')
        .select('id')
        .where((w) =>
          w.or([
            w('practice', '=', true),
            w('status', '=', 'cancelled'),
            // A table that has paid has eaten. At a counter or for a pick-up, paying comes first.
            w.and([w('status', '=', 'closed'), w('channel', 'in', ['waiter', 'table_qr'])]),
          ]),
        ),
    )
    // As far back as the kitchen screen looks: what it no longer shows, nobody can clear.
    .where('firedAt', '>', new Date(ctx.now.getTime() - KITCHEN_SHOWS_MS).toISOString())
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

/** What a guest at a table has spent on average over the last eight weeks, from paid orders that counted them. */
export async function spendPerGuest(ctx: Ctx): Promise<{ fils: number | null }> {
  const since = new Date(ctx.now.getTime() - 56 * 86_400_000).toISOString().slice(0, 10)
  const rows = await ctx.tx
    .selectFrom('ordering.guestOrder as o')
    .innerJoin('ordering.guestCheck as c', 'c.orderId', 'o.id')
    .select(['o.id', 'o.covers', 'c.totalFils'])
    .where('o.branchId', '=', ctx.branch)
    .where('o.businessDay', '>=', since)
    .where('o.status', '=', 'closed')
    .where('o.practice', '=', false)
    .where('o.covers', 'is not', null)
    .where('c.status', '=', 'paid')
    .execute()
  const guests = new Map(rows.map((r) => [r.id, r.covers ?? 0]))
  const covers = [...guests.values()].reduce((sum, n) => sum + n, 0)
  const money = rows.reduce((sum, r) => sum + (r.totalFils ?? 0), 0)
  return { fils: covers > 0 ? Math.round(money / covers) : null }
}

export interface ExportedOrder {
  id: string
  number: number
  businessDay: string
  channel: string
  status: 'open' | 'closed' | 'cancelled'
  openedAt: string
  totalFils: number
  lines: {
    itemId: string | null
    name: string
    nameAr: string | null
    qty: number
    amountFils: number
    sent: boolean
  }[]
}

/** Orders of this branch for other software: by business days, or named ones. Practice is asked for by name. */
export async function exportedOrders(
  ctx: Ctx,
  which: { from: string; to: string } | { ids: readonly string[] },
  practice: boolean,
): Promise<ExportedOrder[]> {
  let query = ctx.tx
    .selectFrom('ordering.guestOrder')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('practice', '=', practice)
  if ('ids' in which) {
    if (which.ids.length === 0) return []
    query = query.where('id', 'in', which.ids)
  } else query = query.where('businessDay', '>=', which.from).where('businessDay', '<=', which.to)
  const orders = await query.orderBy('openedAt').orderBy('id').limit(2000).execute()
  return (await loadStates(ctx, orders)).map((state) => ({
    id: state.order.id,
    number: state.order.number,
    businessDay: state.order.businessDay,
    channel: state.order.channel,
    status: state.order.status as ExportedOrder['status'],
    openedAt: state.order.openedAt,
    totalFils: sumTotals(state.checks).totalFils,
    lines: state.lines
      .filter((l) => l.state !== 'removed' && l.state !== 'cancelled')
      .map((l) => ({
        itemId: l.menuItemId,
        name: l.name,
        nameAr: l.nameAr,
        qty: Number(l.qty),
        amountFils: l.grossFils,
        sent: l.state === 'sent',
      })),
  }))
}
