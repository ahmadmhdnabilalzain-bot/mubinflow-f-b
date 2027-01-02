import type { AlcoholReport, EventPayload } from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import { alcoholicItems } from '../../catalog/index.ts'
import { ingredientIndex, stockList } from '../../stock/index.ts'
import { idOf } from './setup.ts'

type Document = EventPayload<'tax.invoice_issued'> | EventPayload<'tax.credit_note_issued'>

/** Keeps the alcohol lines of an invoice, or takes them off again for a credit note. */
export async function noteAlcoholSales(ctx: Ctx, document: Document, credit: boolean): Promise<void> {
  const ids = [...new Set(document.lines.flatMap((l) => (l.menuItemId ? [l.menuItemId] : [])))]
  const alcoholic = await alcoholicItems(ctx, ids)
  const lines = document.lines.filter(
    (l) => l.type === 'alcohol' || (l.menuItemId !== null && alcoholic.has(l.menuItemId)),
  )
  if (lines.length === 0) return
  const sign = credit ? -1 : 1
  await ctx.tx
    .insertInto('compliance.alcoholSale')
    .values(
      lines.map((line) => ({
        // The same event twice makes the same rows.
        id: idOf(ctx, 'alcohol', document.id, line.lineId),
        companyId: ctx.companyId,
        branchId: document.branchId,
        documentId: document.id,
        lineId: line.lineId,
        documentNumber: document.number,
        credit,
        soldAt: document.issuedAt,
        businessDay: document.businessDay,
        itemName: line.name,
        itemNameAr: line.nameAr,
        qty: sign * line.qty,
        netFils: sign * line.netFils,
        vatFils: sign * line.vatFils,
      })),
    )
    .onConflict((c) => c.doNothing())
    .execute()
  await ctx.live('compliance', { branchId: document.branchId })
}

/** Alcohol sold, received and in stock in this branch, for the holder of the licence. */
export async function alcoholReport(ctx: Ctx, period: { from: string; to: string }): Promise<AlcoholReport> {
  if (period.to < period.from || addDays(period.from, 366) < period.to) {
    throw invalid('period_too_long', 'Choose at most one year')
  }
  const sales = await ctx.tx
    .selectFrom('compliance.alcoholSale')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('businessDay', '>=', period.from)
    .where('businessDay', '<=', period.to)
    .orderBy('soldAt')
    .orderBy('id')
    .execute()
  const drinks = (await ingredientIndex(ctx)).filter((i) => i.category === 'alcohol')
  const ids = drinks.map((i) => i.id)
  const received =
    ids.length === 0
      ? []
      : await ctx.tx
          .selectFrom('compliance.batch')
          .selectAll()
          .where('branchId', '=', ctx.branch)
          .where('ingredientId', 'in', ids)
          .where('receivedOn', '>=', period.from)
          .where('receivedOn', '<=', period.to)
          .orderBy('receivedOn')
          .orderBy('id')
          .execute()
  const stock = ids.length === 0 ? [] : await stockList(ctx, ids)
  return {
    sales: sales.map((s) => ({
      id: s.id,
      soldAt: s.soldAt,
      businessDay: s.businessDay,
      documentNumber: s.documentNumber,
      credit: s.credit,
      name: s.itemName,
      nameAr: s.itemNameAr,
      qty: Number(s.qty),
      netFils: Number(s.netFils),
      vatFils: Number(s.vatFils),
    })),
    received: received.map((b) => ({
      id: b.id,
      receivedOn: b.receivedOn,
      name: b.ingredientName ?? '',
      nameAr: b.ingredientNameAr,
      supplierName: b.supplierName,
      qty: Number(b.qty),
      baseUnit: b.baseUnit as 'g' | 'ml' | 'pc' | null,
    })),
    stock: stock.map((s) => ({
      ingredientId: s.id,
      name: s.name,
      nameAr: s.nameAr,
      qty: s.onHandQty,
      baseUnit: s.baseUnit,
    })),
  }
}
