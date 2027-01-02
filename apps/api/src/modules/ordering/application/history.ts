import type { HistoryRow, orderingApi, PaymentMethod, QueryOf } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { listNames } from '../../identity/index.ts'
import { tableNames } from './shared.ts'
import { billable, loadStates, sumTotals, visibleChecksOf } from './state.ts'
import { orderView } from './view.ts'

export async function history(ctx: Ctx, query: QueryOf<typeof orderingApi.history>) {
  let select = ctx.tx
    .selectFrom('ordering.guestOrder')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('practice', '=', false)
    .orderBy('id', 'desc')
    .limit(query.limit + 1)
  if (query.cursor) select = select.where('id', '<', query.cursor)
  if (query.from) select = select.where('businessDay', '>=', query.from)
  if (query.to) select = select.where('businessDay', '<=', query.to)
  const text = query.q?.trim()
  if (text) {
    const like = `%${text.replace(/[\\%_]/g, '\\$&')}%`
    select = select.where((eb) =>
      eb.or([
        eb('customerName', 'ilike', like),
        eb('waiterName', 'ilike', like),
        eb('phone', 'ilike', like),
        ...(/^\d{1,6}$/.test(text) ? [eb('number', '=', Number(text))] : []),
      ]),
    )
  }
  const rows = await select.execute()
  const states = await loadStates(ctx, rows.slice(0, query.limit))
  const names = await tableNames(ctx)
  const items = states.map((state): HistoryRow => {
    const { order, tableIds, lines } = state
    const totals = sumTotals(visibleChecksOf(state))
    return {
      id: order.id,
      number: order.number,
      businessDay: order.businessDay,
      openedAt: order.openedAt,
      dueAt: order.dueAt,
      closedAt: order.closedAt,
      channel: order.channel as HistoryRow['channel'],
      status: order.status,
      tableNames: names(tableIds),
      covers: order.covers,
      customerName: order.customerName,
      waiterName: order.waiterName,
      totalFils: order.status === 'cancelled' ? 0 : totals.totalFils,
      discountFils: lines.some(billable) ? totals.discountFils : 0,
      cancelledLines: lines.filter((l) => l.state === 'cancelled').length,
      changedAfterBill: order.changedAfterBill,
    }
  })
  return { items, nextCursor: rows.length > query.limit ? (items.at(-1)?.id ?? null) : null }
}

export async function historyDetail(ctx: Ctx, orderId: string) {
  const order = await orderView(ctx, orderId)
  const payments = await ctx.tx
    .selectFrom('ordering.checkPayment as p')
    .innerJoin('ordering.guestCheck as c', 'c.id', 'p.checkId')
    .select(['p.checkId', 'p.method', 'p.amountFils', 'p.tipFils', 'p.paidAt as at'])
    .where('c.orderId', '=', orderId)
    .orderBy('p.id')
    .execute()
  const log = await ctx.tx
    .selectFrom('platform.audit')
    .select(['id', 'at', 'actorName', 'approvedBy', 'action', 'details'])
    .where('entity', '=', 'order')
    .where('entityId', '=', orderId)
    .orderBy('id')
    .execute()
  const people = new Map((await listNames(ctx)).map((p) => [p.id, p.name]))
  return {
    order,
    payments: payments.map((p) => ({ ...p, method: p.method as PaymentMethod })),
    log: log.map((entry) => ({
      id: entry.id,
      at: entry.at,
      who: entry.actorName,
      approvedBy: entry.approvedBy ? (people.get(entry.approvedBy) ?? null) : null,
      action: entry.action,
      details: entry.details as Record<string, unknown>,
    })),
  }
}
