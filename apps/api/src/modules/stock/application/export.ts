import type { Ctx } from '../../../platform/context.ts'
import { returnShare } from '../domain/stock.ts'
import { undoneVoids } from './sales.ts'

export interface SaleCost {
  lineId: string
  part: number
  branchId: string
  menuItemId: string | null
  channel: string
  businessDay: string
  costFils: number
  incomplete: boolean
}

/** What went back onto the shelf when a sent line was cancelled before it was made. */
export interface SaleReturn {
  eventId: string
  branchId: string
  businessDay: string
  valueFils: number
}

export interface CostFilter {
  /** Row ids of sale lines or sale voids, as sync.rows_arrived names them. */
  saleLineRowIds?: string[]
  voidRowIds?: string[]
  days?: { from: string; to: string }
}

/** What sold lines cost and what came back, for modules that keep figures worked out from them. */
export async function saleCostsFor(
  ctx: Ctx,
  filter: CostFilter,
): Promise<{ costs: SaleCost[]; returns: SaleReturn[] }> {
  let costs: SaleCost[] = []
  if (filter.saleLineRowIds?.length || filter.days) {
    let query = ctx.tx
      .selectFrom('stock.saleLine')
      .select([
        'lineId',
        'part',
        'branchId',
        'menuItemId',
        'channel',
        'businessDay',
        'costFils',
        'incomplete',
      ])
      .where('hasRecipe', '=', true)
    // All parts of the lines named, so that the dishes of a set are never added up by halves.
    const rowIds = filter.saleLineRowIds
    if (rowIds)
      query = query.where('lineId', 'in', (eb) =>
        eb.selectFrom('stock.saleLine as named').select('named.lineId').where('named.id', 'in', rowIds),
      )
    if (filter.days)
      query = query.where('businessDay', '>=', filter.days.from).where('businessDay', '<=', filter.days.to)
    costs = await query.execute()
  }

  return { costs, returns: await returnsFor(ctx, filter) }
}

/** What the food of each of these lines cost when it was sent, for the whole line. Missing where no recipe says. */
export async function costsOfLines(
  ctx: Ctx,
  lineIds: readonly string[],
): Promise<Map<string, { qty: number; costFils: number }>> {
  const costs = new Map<string, { qty: number; costFils: number }>()
  if (lineIds.length === 0) return costs
  const rows = await ctx.tx
    .selectFrom('stock.saleLine')
    .select(['lineId', 'qty', 'costFils'])
    .where('lineId', 'in', [...lineIds])
    .where('hasRecipe', '=', true)
    .execute()
  for (const row of rows) {
    const known = costs.get(row.lineId)
    // The dishes of a set are rows of their own, each for the same number of sets.
    costs.set(row.lineId, { qty: row.qty, costFils: (known?.costFils ?? 0) + Number(row.costFils) })
  }
  return costs
}

/**
 * The cost share of each cancelled line, worked out as it was announced: from the frozen cost of the sale line, each
 * cancellation taking its part of what was left.
 */
async function returnsFor(ctx: Ctx, filter: CostFilter): Promise<SaleReturn[]> {
  if (!filter.voidRowIds?.length && !filter.days) return []
  let wanted = ctx.tx
    .selectFrom('stock.saleVoid')
    .innerJoin('stock.saleLine', (join) =>
      join
        .onRef('stock.saleLine.lineId', '=', 'stock.saleVoid.lineId')
        .onRef('stock.saleLine.part', '=', 'stock.saleVoid.part'),
    )
    .select(['stock.saleVoid.lineId', 'stock.saleVoid.part'])
    .where('stock.saleVoid.made', '=', false)
    .where('stock.saleVoid.applied', '=', true)
  if (filter.voidRowIds) wanted = wanted.where('stock.saleVoid.id', 'in', filter.voidRowIds)
  if (filter.days)
    wanted = wanted
      .where('stock.saleLine.businessDay', '>=', filter.days.from)
      .where('stock.saleLine.businessDay', '<=', filter.days.to)
  const lines = await wanted.execute()
  if (lines.length === 0) return []

  const ids = [...new Set(lines.map((l) => l.lineId))]
  const sales = await ctx.tx
    .selectFrom('stock.saleLine')
    .select(['lineId', 'part', 'qty', 'costFils', 'branchId', 'businessDay'])
    .where('lineId', 'in', ids)
    .execute()
  const voids = await ctx.tx
    .selectFrom('stock.saleVoid')
    .select(['id', 'lineId', 'part', 'qty', 'eventId'])
    .where('lineId', 'in', ids)
    .where('made', '=', false)
    .where('applied', '=', true)
    .orderBy('createdAt')
    .orderBy('id')
    .execute()

  const undone = await undoneVoids(ctx, ids)
  return sales.flatMap((sale) => {
    let before = 0
    return voids
      .filter((v) => v.lineId === sale.lineId && v.part === sale.part)
      .flatMap((v) => {
        const valueFils = returnShare(sale.costFils, sale.qty, before, v.qty)
        // A cancellation taken back no longer counts against what is left of the line.
        if (!undone.has(v.id)) before += v.qty
        return valueFils === 0
          ? []
          : [{ eventId: v.eventId, branchId: sale.branchId, businessDay: sale.businessDay, valueFils }]
      })
  })
}
