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
  type PurchaseForReturn,
  purchaseEntries,
  type SaleForReturn,
  salesEntries,
} from '../domain/vat-return.ts'
import { intercompanyAnswer } from './intercompany.ts'
import { ofEntities, soldBy, stored, type TaxScope, taxScope } from './scope.ts'

const notFiled = (type: string, id: string) =>
  sql<boolean>`not exists (select 1 from tax.vat_return_item r where r.source_type = ${sql.raw(type)} and r.source_id = ${sql.ref(id)})`

/** Everything not yet declared, up to the end of the period. */
async function openDocuments(ctx: Ctx, from: string, to: string, scope: TaxScope): Promise<VatDocument[]> {
  const filed = await ctx.tx
    .selectFrom('tax.vatReturn')
    .select(['periodFrom', 'periodTo'])
    .where(ofEntities(ctx, 'legalEntityId', [scope.head.id]))
    .execute()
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
    .where(soldBy(ctx, 'i.seller', scope.ids))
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
    .where(soldBy(ctx, 'i.seller', scope.ids))
    .where(notFiled("'credit_note'", 'c.id'))
    .orderBy('c.number')
    .execute()
  const others = await ctx.tx
    .selectFrom('tax.otherSale as o')
    .selectAll('o')
    .where('o.date', '<=', to)
    .where(ofEntities(ctx, 'o.legalEntityId', scope.ids))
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
    .where(ofEntities(ctx, 'p.legalEntityId', scope.ids))
    .where(notFiled('p.source_type', 'p.sourceId'))
    .orderBy('p.date')
    .execute()

  const between = await betweenCompanies(ctx, to, scope)
  return [
    ...salesEntries([...sales, ...assetSales, ...between.sales.filter((s) => belongs(s.date))], late),
    ...purchaseEntries(
      [
        ...purchases.map((p) => ({ ...p, blockedCash: blocked.has(p.sourceId) })),
        ...between.purchases,
      ].filter((p) => belongs(p.date)),
      late,
    ),
  ]
}

/**
 * Stock that passed between two of the companies, where the business charges VAT on it: a sale of the sender and a
 * purchase of the receiver. Within one tax group it is no supply.
 */
async function betweenCompanies(ctx: Ctx, to: string, scope: TaxScope) {
  const none = { sales: [] as SaleForReturn[], purchases: [] as PurchaseForReturn[] }
  if (!scope.several || (await intercompanyAnswer(ctx)) !== 'charge') return none
  const covered = new Set(scope.ids)
  const rows = await ctx.tx
    .selectFrom('tax.intercompany')
    .selectAll()
    .where('date', '<=', to)
    .orderBy('number')
    .execute()
  const declared = new Set(
    (
      await ctx.tx
        .selectFrom('tax.vatReturnItem')
        .select(['sourceType', 'sourceId'])
        .where('sourceType', 'in', ['intercompany_out', 'intercompany_in'])
        .execute()
    ).map((r) => `${r.sourceType}:${r.sourceId}`),
  )
  for (const r of rows) {
    const sends = covered.has(r.fromEntityId)
    const receives = covered.has(r.toEntityId)
    if (sends === receives || r.vatFils === 0) continue
    const name = (p: unknown) => (p as { name: string }).name
    if (sends && !declared.has(`intercompany_out:${r.id}`)) {
      none.sales.push({
        sourceType: 'intercompany_out',
        sourceId: r.id,
        number: r.number,
        date: r.date,
        party: name(r.buyer),
        emirate: (r.seller as { emirate: Emirate }).emirate,
        breakdown: [{ category: 'S', taxableFils: r.netFils, vatFils: r.vatFils }],
      })
    }
    if (receives && !declared.has(`intercompany_in:${r.id}`)) {
      none.purchases.push({
        sourceType: 'intercompany_in',
        sourceId: r.id,
        number: r.number,
        date: r.date,
        party: name(r.seller),
        netFils: r.netFils,
        recoverableVatFils: scope.trn ? r.vatFils : 0,
        blockedCash: false,
      })
    }
  }
  return none
}

const dueOn = (to: string) => addDays(to, VAT_RETURN.dueDays)

export async function vatReturn(
  ctx: Ctx,
  period: { from: string; to: string; entityId?: string | null | undefined },
): Promise<VatReturn> {
  const scope = await taxScope(ctx, period.entityId)
  const about = scope.several
    ? { business: { id: scope.head.id, name: scope.head.name, trn: scope.trn, grouped: scope.grouped } }
    : {}
  if (period.to < period.from) throw invalid('bad_period', 'The period ends before it starts')
  const filed = await ctx.tx
    .selectFrom('tax.vatReturn')
    .selectAll()
    .where('periodFrom', '=', period.from)
    .where('periodTo', '=', period.to)
    .where(ofEntities(ctx, 'legalEntityId', [scope.head.id]))
    .executeTakeFirst()
  if (filed) {
    // Dated in these days but not in any return: a venue sent them late. The next return takes them.
    const waiting = await openDocuments(ctx, period.from, period.to, scope)
    const arrivedAfterFiling = new Set(
      waiting.filter((d) => d.date >= period.from).map((d) => `${d.sourceType}:${d.sourceId}`),
    ).size
    return {
      ...(filed.snapshot as VatReturn),
      ...about,
      filed: { at: filed.filedAt, reference: filed.reference },
      arrivedAfterFiling,
    }
  }
  const documents = await openDocuments(ctx, period.from, period.to, scope)
  const { from, to } = period
  return { from, to, dueOn: dueOn(to), filed: null, boxes: boxesOf(documents), documents, ...about }
}

export async function listVatReturns(ctx: Ctx, entityId?: string | null) {
  const scope = await taxScope(ctx, entityId)
  const rows = await ctx.tx
    .selectFrom('tax.vatReturn')
    .select(['periodFrom', 'periodTo', 'filedAt', 'netFils'])
    .where(ofEntities(ctx, 'legalEntityId', [scope.head.id]))
    .orderBy('periodFrom', 'desc')
    .execute()
  return rows.map((r) => ({ from: r.periodFrom, to: r.periodTo, filedAt: r.filedAt, netFils: r.netFils }))
}

/** Freezes what was declared. Anything that arrives later for these dates goes into the next return. */
export async function fileVatReturn(
  ctx: Ctx,
  input: {
    from: string
    to: string
    reference?: string | null | undefined
    entityId?: string | null | undefined
  },
): Promise<VatReturn> {
  await ctx.lock('tax.vat_return')
  if (input.to >= localDate(ctx.now)) throw invalid('period_open', 'This period has not ended yet')
  const scope = await taxScope(ctx, input.entityId)
  const overlap = await ctx.tx
    .selectFrom('tax.vatReturn')
    .select('id')
    .where(ofEntities(ctx, 'legalEntityId', [scope.head.id]))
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
      legalEntityId: stored(ctx, scope.head),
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
