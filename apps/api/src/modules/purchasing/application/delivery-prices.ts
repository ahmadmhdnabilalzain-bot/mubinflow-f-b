import type { PurchaseOrder } from '@mubinflow/contracts'
import { roundDiv } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { cheapestOffers } from './orders.ts'

interface Delivered {
  ingredientId: string
  orderLineId?: string | null | undefined
  packQty: number
}
interface Known {
  priceFils: number
  packQty: number
}

const forPack = (known: Known, packQty: number) =>
  Number(roundDiv(BigInt(known.priceFils) * BigInt(packQty), BigInt(known.packQty)))

/**
 * What a pack is worth when whoever takes it in may not see prices: what was ordered, else this supplier's own
 * price, else what it last cost, else anybody's offer. Nothing known counts as nothing, and the bill puts it right.
 */
export async function deliveryPrices(
  ctx: Ctx,
  supplierId: string,
  lines: readonly Delivered[],
  orderLines: ReadonlyMap<string, PurchaseOrder['lines'][number]>,
): Promise<number[]> {
  const ids = [...new Set(lines.map((l) => l.ingredientId))]
  const listed = await ctx.tx
    .selectFrom('purchasing.price')
    .distinctOn('ingredientId')
    .select(['ingredientId', 'priceFils', 'packQty'])
    .where('supplierId', '=', supplierId)
    .where('ingredientId', 'in', ids)
    .orderBy('ingredientId')
    .orderBy('recordedAt', 'desc')
    .execute()
  const paid = await ctx.tx
    .selectFrom('purchasing.receiptLine as l')
    .innerJoin('purchasing.receipt as r', 'r.id', 'l.receiptId')
    .distinctOn('l.ingredientId')
    .select(['l.ingredientId', 'l.priceFils', 'l.packQty'])
    .where('l.ingredientId', 'in', ids)
    .where('l.priceFils', '>', 0)
    .orderBy('l.ingredientId')
    .orderBy('r.createdAt', 'desc')
    .execute()
  const offers = await cheapestOffers(ctx, ids)
  const supplierPrice = new Map(listed.map((p) => [p.ingredientId, p]))
  const lastPaid = new Map(paid.map((p) => [p.ingredientId, p]))
  return lines.map((line) => {
    const known =
      (line.orderLineId ? orderLines.get(line.orderLineId) : undefined) ??
      supplierPrice.get(line.ingredientId) ??
      lastPaid.get(line.ingredientId) ??
      offers.get(line.ingredientId)?.[0]
    return known ? forPack(known, line.packQty) : 0
  })
}
