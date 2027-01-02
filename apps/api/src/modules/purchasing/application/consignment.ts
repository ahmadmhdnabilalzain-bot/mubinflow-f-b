import type { BillInput, ConsignmentReturnInput, ConsignmentRow } from '@mubinflow/contracts'
import { localDate } from '@mubinflow/core'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import { stockList } from '../../stock/index.ts'
import { priceOfPacks, qtyOf } from '../domain/amounts.ts'
import { splitUsed } from '../domain/consignment.ts'

interface Held {
  supplierId: string
  ingredientId: string
  outstandingQty: number
  since: string
  /** The newest agreed price. */
  packName: string
  packQty: number
  priceFils: number
}

/** What was left with this branch on consignment and is neither billed nor given back. */
async function outstanding(ctx: Ctx): Promise<Map<string, Held>> {
  const key = (supplierId: string, ingredientId: string) => `${supplierId}:${ingredientId}`
  const out = new Map<string, Held>()
  const delivered = await ctx.tx
    .selectFrom('purchasing.receiptLine as l')
    .innerJoin('purchasing.receipt as r', 'r.id', 'l.receiptId')
    .select([
      'r.supplierId',
      'r.receivedOn',
      'l.ingredientId',
      'l.packName',
      'l.packQty',
      'l.packs',
      'l.freePacks',
      'l.priceFils',
    ])
    .where('r.branchId', '=', ctx.branch)
    .where('l.consigned', '=', true)
    .orderBy('r.createdAt')
    .execute()
  for (const d of delivered) {
    const id = key(d.supplierId, d.ingredientId)
    const before = out.get(id)
    out.set(id, {
      supplierId: d.supplierId,
      ingredientId: d.ingredientId,
      outstandingQty: (before?.outstandingQty ?? 0) + qtyOf(d.packQty, d.packs + d.freePacks),
      since: before?.since ?? d.receivedOn,
      packName: d.packName,
      packQty: d.packQty,
      priceFils: d.priceFils,
    })
  }
  if (out.size === 0) return out
  const billed = await ctx.tx
    .selectFrom('purchasing.billLine as l')
    .innerJoin('purchasing.bill as b', 'b.id', 'l.billId')
    .select(['b.supplierId', 'l.ingredientId', 'l.qty'])
    .where('b.branchId', '=', ctx.branch)
    .where('l.consigned', '=', true)
    .execute()
  const returned = await ctx.tx
    .selectFrom('purchasing.consignmentReturn')
    .select(['supplierId', 'ingredientId', 'qty'])
    .where('branchId', '=', ctx.branch)
    .execute()
  for (const gone of [...billed, ...returned]) {
    const held = out.get(key(gone.supplierId, gone.ingredientId ?? ''))
    if (held) held.outstandingQty -= gone.qty ?? 0
  }
  for (const [id, held] of out) if (held.outstandingQty <= 0) out.delete(id)
  return out
}

export async function consignment(ctx: Ctx): Promise<ConsignmentRow[]> {
  const held = [...(await outstanding(ctx)).values()]
  if (held.length === 0) return []
  const stock = new Map(
    (
      await stockList(
        ctx,
        held.map((h) => h.ingredientId),
      )
    ).map((s) => [s.id, s]),
  )
  const suppliers = new Map(
    (await ctx.tx.selectFrom('purchasing.supplier').select(['id', 'name', 'nameAr']).execute()).map((s) => [
      s.id,
      s,
    ]),
  )
  const rows = [...Map.groupBy(held, (h) => h.ingredientId)].flatMap(([ingredientId, left]) => {
    const item = stock.get(ingredientId)
    if (!item) return []
    return splitUsed(item.onHandQty, left).map((l) => ({
      ingredientId,
      name: item.name,
      nameAr: item.nameAr,
      baseUnit: item.baseUnit,
      supplierId: l.supplierId,
      supplierName: suppliers.get(l.supplierId)?.name ?? '',
      supplierNameAr: suppliers.get(l.supplierId)?.nameAr ?? null,
      heldQty: l.heldQty,
      usedQty: l.usedQty,
      packName: l.packName,
      packQty: l.packQty,
      priceFils: l.priceFils,
      owedFils: priceOfPacks(l.priceFils, Math.round((l.usedQty * 1_000) / l.packQty)),
    }))
  })
  return rows.sort((a, b) => a.supplierName.localeCompare(b.supplierName) || a.name.localeCompare(b.name))
}

/** What will be billed for what has been used of suppliers' goods, at the agreed prices, without VAT. */
export const consignmentOwed = async (ctx: Ctx): Promise<number> =>
  (await consignment(ctx)).reduce((sum, row) => sum + row.owedFils, 0)

/** A bill for consigned goods cannot pay for more than this supplier still has here. */
export async function checkConsigned(
  ctx: Ctx,
  supplierId: string,
  lines: z.output<typeof BillInput>['lines'],
): Promise<void> {
  const consigned = lines.filter((l) => l.consigned)
  if (consigned.length === 0) return
  await ctx.lock(`purchasing.consignment:${ctx.branch}`)
  const held = await outstanding(ctx)
  for (const [ingredientId, own] of Map.groupBy(consigned, (l) => l.ingredientId ?? '')) {
    const qty = own.reduce((s, l) => s + (l.qty ?? 0), 0)
    const left = held.get(`${supplierId}:${ingredientId}`)?.outstandingQty ?? 0
    if (own.some((l) => l.account !== 'stock') || qty > left) {
      throw invalid('consigned_more', 'This is more than the supplier has here on consignment')
    }
  }
}

export async function returnConsigned(ctx: Ctx, input: z.output<typeof ConsignmentReturnInput>) {
  await ctx.lock(`purchasing.consignment:${ctx.branch}`)
  const rows = await consignment(ctx)
  const returnId = ctx.newId()
  for (const line of input.lines) {
    const row = rows.find((r) => r.supplierId === input.supplierId && r.ingredientId === line.ingredientId)
    if (!row || line.qty > row.heldQty) {
      throw invalid('consigned_not_here', 'That much of theirs is not on the shelf')
    }
    await ctx.tx
      .insertInto('purchasing.consignmentReturn')
      .values({
        id: ctx.newId(),
        companyId: ctx.companyId,
        createdAt: ctx.now.toISOString(),
        branchId: ctx.branch,
        supplierId: input.supplierId,
        ingredientId: line.ingredientId,
        qty: line.qty,
        returnedByName: ctx.actor.name,
      })
      .execute()
  }
  await ctx.emit('purchasing.consignment_returned', {
    returnId,
    supplierId: input.supplierId,
    day: localDate(ctx.now),
    lines: input.lines,
  })
  await ctx.audit('purchasing.consignment_returned', { entity: 'supplier', entityId: input.supplierId })
  await ctx.live('purchasing')
  return { ok: true as const }
}
