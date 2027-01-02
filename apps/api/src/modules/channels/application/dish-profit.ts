/**
 * What each dish really leaves on each app: its sales less the commission, what else the app kept, packaging and food.
 * Commission and what the app kept come from the payout files that were read; for an order on no file yet, the
 * commission is worked out from the contract and the row says how many orders that was.
 */
import type { AppOrderLine, DishProfitRow } from '@mubinflow/contracts'
import { can } from '../../../platform/actor.ts'
import type { Ctx } from '../../../platform/context.ts'
import { itemIndex } from '../../catalog/index.ts'
import { expectedCost } from '../../stock/index.ts'
import { DEDUCTIONS, share } from '../domain/dish-profit.ts'
import { expectedCommission } from '../domain/statement.ts'
import { toAccount } from './shared.ts'

export async function dishProfit(ctx: Ctx, query: { from: string; to: string }): Promise<DishProfitRow[]> {
  const found = await ctx.tx
    .selectFrom('channels.appOrder')
    .selectAll()
    .where('businessDay', '>=', query.from)
    .where('businessDay', '<=', query.to)
    .execute()
  // Each person sees the branches whose money they may see.
  const orders = found.filter((o) => can(ctx.actor, 'channels.money', o.branchId))
  const ids = orders.map((o) => o.id)
  if (ids.length === 0) return []
  const apps = new Map(
    (await ctx.tx.selectFrom('channels.app').selectAll().execute()).map((a) => [a.id, toAccount(a)]),
  )
  const paid = await ctx.tx
    .selectFrom('channels.statementLine')
    .select(['appOrderId', 'feeFils'])
    .where('appOrderId', 'in', ids)
    .execute()
  const fees = new Map<string, number>()
  for (const l of paid) {
    const id = l.appOrderId as string
    fees.set(id, (fees.get(id) ?? 0) + l.feeFils)
  }
  const claims = await ctx.tx
    .selectFrom('channels.difference')
    .select(['appOrderId', 'claimFils', 'state'])
    .where('appOrderId', 'in', ids)
    .where('kind', 'in', [...DEDUCTIONS])
    // Paid back was never lost. Accepted is already among the commission lines of the files.
    .where('state', 'in', ['open', 'reversed'])
    .execute()
  const deductions = new Map<string, number>()
  /** Refunded to the guest after it was made: the sale is gone, the food and the box are spent. */
  const refunded = new Set<string>()
  for (const d of claims) {
    const id = d.appOrderId as string
    if (d.state === 'reversed') refunded.add(id)
    else deductions.set(id, (deductions.get(id) ?? 0) + d.claimFils)
  }
  const names = new Map((await itemIndex(ctx)).map((i) => [i.id, i]))
  const rows = new Map<string, DishProfitRow>()

  for (const order of orders) {
    const app = apps.get(order.appId)
    const sold = order.sold as unknown as Parameters<typeof expectedCost>[1]
    const deducted = deductions.get(order.id) ?? 0
    // An order that was sold, or one called off that the app still charged for.
    const isSale = order.invoiceId !== null && ['accepted', 'ready', 'handed_over'].includes(order.state)
    const made = isSale || refunded.has(order.id)
    if (!app || sold.length === 0 || (!made && deducted === 0)) continue
    const lines = order.lines as unknown as AppOrderLine[]
    const weights = lines.map(
      (l) => (l.unitFils + l.options.reduce((s, o) => s + o.priceFils * o.qty, 0)) * l.qty,
    )
    const fee = fees.get(order.id)
    const parts = {
      salesFils: share(isSale ? (order.netFils ?? 0) : 0, weights),
      offersFils: share(isSale ? order.discountFils : 0, weights),
      commissionFils: share(fee ?? (isSale ? expectedCommission(app.terms, order) : 0), weights),
      deductionsFils: share(deducted, weights),
      packagingFils: share(made ? app.rules.packagingFils : 0, weights),
    }
    const food = made ? await expectedCost(ctx.inBranch(order.branchId), sold) : null
    const seen = new Set<string>()
    for (const [i, line] of lines.entries()) {
      const item = line.menuItemId ? names.get(line.menuItemId) : undefined
      const key = `${order.appId}:${line.menuItemId ?? line.name}`
      const row = rows.get(key) ?? {
        appId: order.appId,
        appName: app.name,
        menuItemId: line.menuItemId,
        name: item?.name ?? line.name,
        nameAr: item?.nameAr ?? null,
        qty: 0,
        orders: 0,
        estimatedOrders: 0,
        salesFils: 0,
        offersFils: 0,
        commissionFils: 0,
        deductionsFils: 0,
        packagingFils: 0,
        foodFils: 0,
        profitFils: 0,
        costIncomplete: false,
      }
      rows.set(key, row)
      if (made) row.qty += line.qty * 1_000
      // A dish twice on one order is one order.
      if (!seen.has(key)) {
        row.orders += 1
        if (fee === undefined) row.estimatedOrders += 1
        seen.add(key)
      }
      row.salesFils += parts.salesFils[i] ?? 0
      row.offersFils += parts.offersFils[i] ?? 0
      row.commissionFils += parts.commissionFils[i] ?? 0
      row.deductionsFils += parts.deductionsFils[i] ?? 0
      row.packagingFils += parts.packagingFils[i] ?? 0
      const cost = food?.lines.find((c) => c.lineId === sold[i]?.lineId)
      row.foodFils += cost?.costFils ?? 0
      row.costIncomplete ||= cost?.incomplete ?? false
    }
  }
  return (
    [...rows.values()]
      .map((row) => ({
        ...row,
        profitFils:
          row.salesFils - row.commissionFils - row.deductionsFils - row.packagingFils - row.foodFils,
      }))
      // The worst first: those are the ones to take off an app.
      .sort((a, b) => a.profitFils - b.profitFils || a.name.localeCompare(b.name))
  )
}
