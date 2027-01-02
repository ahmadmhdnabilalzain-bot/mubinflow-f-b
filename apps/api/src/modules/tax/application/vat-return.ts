import type { Emirate, VatDocument, VatReturn } from '@mubinflow/contracts'
import { addDays, localDate, type VatBreakdown } from '@mubinflow/core'
import { VAT_RETURN } from '@mubinflow/uae-rules'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { conflict, invalid } from '../../../platform/errors.ts'
import {
  blockedCashPurchases,
  boxesOf,
  purchaseEntries,
  type SaleForReturn,
  salesEntries,
} from '../domain/vat-return.ts'

const notFiled = (type: string, id: string) =>
  sql<boolean>`not exists (select 1 from tax.vat_return_item r where r.source_type = ${sql.raw(type)} and r.source_id = ${sql.ref(id)})`

/** Everything not yet declared, up to the end of the period. */
async function openDocuments(ctx: Ctx, from: string, to: string): Promise<VatDocument[]> {
  const filed = await ctx.tx.selectFrom('tax.vatReturn').select(['periodFrom', 'periodTo']).execute()
  const inFiled = (date: string) => filed.some((f) => date >= f.periodFrom && date <= f.periodTo)
  // Older documents that no return has seen belong here only when their own period was already filed.
  const belongs = (date: string) => date >= from || inFiled(date)
  const late = (date: string) => date < from

  const invoices = await ctx.tx
    .selectFrom('tax.invoice as i')
    .select([
      'i.id',
      'i.number',
      'i.businessDay',
      'i.vatBreakdown',
      sql<string | null>`i.buyer ->> 'name'`.as('party'),
      sql<Emirate>`i.seller ->> 'emirate'`.as('emirate'),
    ])
    .where('i.businessDay', '<=', to)
    .where(notFiled("'invoice'", 'i.id'))
    .orderBy('i.number')
    .execute()
  const notes = await ctx.tx
    .selectFrom('tax.creditNote as c')
    .innerJoin('tax.invoice as i', 'i.id', 'c.invoiceId')
    .select([
      'c.id',
      'c.number',
      'c.businessDay',
      'c.vatBreakdown',
      sql<string | null>`i.buyer ->> 'name'`.as('party'),
      sql<Emirate>`i.seller ->> 'emirate'`.as('emirate'),
    ])
    .where('c.businessDay', '<=', to)
    .where(notFiled("'credit_note'", 'c.id'))
    .orderBy('c.number')
    .execute()
  const others = await ctx.tx
    .selectFrom('tax.otherSale as o')
    .selectAll('o')
    .where('o.date', '<=', to)
    .where(notFiled("'asset_sale'", 'o.sourceId'))
    .orderBy('o.number')
    .execute()
  const assetSales: SaleForReturn[] = others
    .filter((o) => belongs(o.date))
    .map((o) => ({
      sourceType: 'asset_sale',
      sourceId: o.sourceId,
      number: o.number,
      date: o.date,
      party: o.party,
      emirate: o.emirate as Emirate,
      breakdown: [{ category: 'S', taxableFils: o.netFils, vatFils: o.vatFils }],
    }))
  const sales: SaleForReturn[] = [
    ...invoices.map((r) => ({ row: r, type: 'invoice' as const, sign: 1 })),
    ...notes.map((r) => ({ row: r, type: 'credit_note' as const, sign: -1 })),
  ]
    .filter(({ row }) => belongs(row.businessDay))
    .map(({ row, type, sign }) => ({
      sourceType: type,
      sourceId: row.id,
      number: row.number,
      date: row.businessDay,
      party: row.party,
      emirate: row.emirate,
      breakdown: (row.vatBreakdown as VatBreakdown[]).map((b) => ({
        category: b.category,
        taxableFils: sign * b.taxableFils,
        vatFils: sign * b.vatFils,
      })),
    }))

  const cash = await ctx.tx.selectFrom('tax.cashPayment').select(['sourceId', 'date', 'amountFils']).execute()
  const blocked = blockedCashPurchases(cash)
  const purchases = await ctx.tx
    .selectFrom('tax.purchase as p')
    .selectAll()
    .where('p.date', '<=', to)
    .where(notFiled('p.source_type', 'p.sourceId'))
    .orderBy('p.date')
    .execute()

  return [
    ...salesEntries([...sales, ...assetSales], late),
    ...purchaseEntries(
      purchases.filter((p) => belongs(p.date)).map((p) => ({ ...p, blockedCash: blocked.has(p.sourceId) })),
      late,
    ),
  ]
}

const dueOn = (to: string) => addDays(to, VAT_RETURN.dueDays)

export async function vatReturn(ctx: Ctx, period: { from: string; to: string }): Promise<VatReturn> {
  if (period.to < period.from) throw invalid('bad_period', 'The period ends before it starts')
  const filed = await ctx.tx
    .selectFrom('tax.vatReturn')
    .selectAll()
    .where('periodFrom', '=', period.from)
    .where('periodTo', '=', period.to)
    .executeTakeFirst()
  if (filed) {
    // Dated in these days but not in any return: a venue sent them late. The next return takes them.
    const waiting = await openDocuments(ctx, period.from, period.to)
    const arrivedAfterFiling = new Set(
      waiting.filter((d) => d.date >= period.from).map((d) => `${d.sourceType}:${d.sourceId}`),
    ).size
    return {
      ...(filed.snapshot as VatReturn),
      filed: { at: filed.filedAt, reference: filed.reference },
      arrivedAfterFiling,
    }
  }
  const documents = await openDocuments(ctx, period.from, period.to)
  return { ...period, dueOn: dueOn(period.to), filed: null, boxes: boxesOf(documents), documents }
}

export async function listVatReturns(ctx: Ctx) {
  const rows = await ctx.tx
    .selectFrom('tax.vatReturn')
    .select(['periodFrom', 'periodTo', 'filedAt', 'netFils'])
    .orderBy('periodFrom', 'desc')
    .execute()
  return rows.map((r) => ({ from: r.periodFrom, to: r.periodTo, filedAt: r.filedAt, netFils: r.netFils }))
}

/** Freezes what was declared. Anything that arrives later for these dates goes into the next return. */
export async function fileVatReturn(
  ctx: Ctx,
  input: { from: string; to: string; reference?: string | null | undefined },
): Promise<VatReturn> {
  await ctx.lock('tax.vat_return')
  if (input.to >= localDate(ctx.now)) throw invalid('period_open', 'This period has not ended yet')
  const overlap = await ctx.tx
    .selectFrom('tax.vatReturn')
    .select('id')
    .where('periodFrom', '<=', input.to)
    .where('periodTo', '>=', input.from)
    .executeTakeFirst()
  if (overlap) throw conflict('already_filed', 'These dates are already filed')
  const result = await vatReturn(ctx, input)
  const id = ctx.newId()
  const net = result.boxes.find((b) => b.box === '14')?.vatFils ?? 0
  await ctx.tx
    .insertInto('tax.vatReturn')
    .values({
      id,
      companyId: ctx.companyId,
      periodFrom: input.from,
      periodTo: input.to,
      filedAt: ctx.now.toISOString(),
      filedBy: ctx.actor.id,
      reference: input.reference ?? null,
      snapshot: json(result),
      netFils: net,
    })
    .execute()
  const items = new Map(result.documents.map((d) => [`${d.sourceType}:${d.sourceId}`, d]))
  const rows = [...items.values()].map((d) => ({
    id: ctx.newId(),
    companyId: ctx.companyId,
    vatReturnId: id,
    sourceType: d.sourceType,
    sourceId: d.sourceId,
  }))
  for (let i = 0; i < rows.length; i += 1_000) {
    await ctx.tx
      .insertInto('tax.vatReturnItem')
      .values(rows.slice(i, i + 1_000))
      .execute()
  }
  await ctx.audit('tax.vat_return_filed', {
    entity: 'vat_return',
    entityId: id,
    details: { from: input.from, to: input.to, netFils: net },
  })
  await ctx.live('tax', { branchId: null })
  return { ...result, filed: { at: ctx.now.toISOString(), reference: input.reference ?? null } }
}
