import type { CreditNoteDocument, InvoiceDocument, InvoiceLine, InvoiceTotals } from '@mubinflow/contracts'
import { UAE_OFFSET_MINUTES } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import type { AddedTip, BillRefund } from '../../payments/index.ts'
import type { SaleCost, SaleReturn } from '../../stock/index.ts'
import { shareCost } from '../domain/cost.ts'
import { stableId } from './ids.ts'

/**
 * The one place where sales figures are written. Events, sync and a rebuild all come through here, and writing the
 * same thing twice changes nothing.
 */

const hourOf = (at: string) => new Date(Date.parse(at) + UAE_OFFSET_MINUTES * 60_000).getUTCHours()

const amounts = (totals: InvoiceTotals, sign: 1 | -1) => ({
  netFils: sign * totals.netFils,
  discountFils: sign * totals.discountFils,
  serviceChargeFils: sign * totals.serviceChargeFils,
  municipalityFeeFils: sign * totals.municipalityFeeFils,
  vatFils: sign * totals.vatFils,
  roundingFils: sign * totals.roundingFils,
  totalFils: sign * totals.totalFils,
})

async function insertLines(
  ctx: Ctx,
  saleId: string,
  about: { branchId: string; businessDay: string; channel: string },
  lines: readonly InvoiceLine[],
  sign: 1 | -1,
  /** True for a line whose cost will never come here, so that it is not reported as missing. */
  nothingCooked: (line: InvoiceLine) => boolean = () => false,
) {
  if (lines.length === 0) return
  await ctx.tx
    .insertInto('insights.saleLine')
    .values(
      lines.map((line, position) => ({
        id: stableId(ctx.companyId, 'line', saleId, String(position)),
        companyId: ctx.companyId,
        branchId: about.branchId,
        saleId,
        position,
        businessDay: about.businessDay,
        channel: about.channel,
        lineId: line.lineId,
        menuItemId: line.menuItemId,
        name: line.name,
        nameAr: line.nameAr,
        type: line.type,
        qty: sign * line.qty,
        grossFils: sign * line.grossFils,
        discountFils: sign * line.discountFils,
        netFils: sign * line.netFils,
        vatFils: sign * line.vatFils,
        vatCategory: line.vatCategory,
        costed: nothingCooked(line),
      })),
    )
    .onConflict((c) => c.doNothing())
    .execute()
}

/** Returns the lines whose cost became known or changed, for the rules that watch margins. */
export async function recordInvoice(ctx: Ctx, invoice: InvoiceDocument): Promise<CostedLine[]> {
  await ctx.tx
    .insertInto('insights.sale')
    .values({
      id: invoice.id,
      companyId: ctx.companyId,
      branchId: invoice.branchId,
      doc: 'invoice',
      invoiceId: invoice.id,
      number: invoice.number,
      businessDay: invoice.businessDay,
      issuedAt: invoice.issuedAt,
      hour: hourOf(invoice.issuedAt),
      channel: invoice.channel,
      orderId: invoice.orderId,
      staffId: invoice.staffId,
      guestId: invoice.guestId,
      tableName: invoice.tableName,
      covers: invoice.covers,
      replacesInvoiceId: invoice.replacesInvoiceId ?? null,
      ...amounts(invoice.totals, 1),
    })
    .onConflict((c) => c.column('id').doNothing())
    .execute()
  // Lines and payments are added also when the invoice is known: a venue's first copy brings them in parts.
  // Lines of a replacement that the old invoice had are costed there. Ones added since are costed here.
  const costedBefore = invoice.replacesInvoiceId
    ? new Set(
        (
          await ctx.tx
            .selectFrom('insights.saleLine')
            .select('lineId')
            .where('saleId', '=', invoice.replacesInvoiceId)
            .execute()
        ).map((l) => l.lineId),
      )
    : new Set<string>()
  await insertLines(ctx, invoice.id, invoice, invoice.lines, 1, (line) => costedBefore.has(line.lineId))
  // Money that was on the replaced invoice stays counted with it.
  const money = invoice.replacesInvoiceId ? invoice.payments.filter((p) => p.fresh) : invoice.payments
  if (money.length > 0) {
    await ctx.tx
      .insertInto('insights.tender')
      .values(
        money.map((p, i) => ({
          id: stableId(ctx.companyId, 'tender', invoice.id, String(i)),
          companyId: ctx.companyId,
          branchId: invoice.branchId,
          sourceType: 'sale',
          sourceId: invoice.id,
          businessDay: invoice.businessDay,
          method: p.method,
          // What went back is counted by its own refund.
          amountFils: p.amountFils + (p.returnedFils ?? 0),
          tipFils: p.tipFils,
        })),
      )
      .onConflict((c) => c.doNothing())
      .execute()
  }
  return settleCost(
    ctx,
    invoice.lines.map((l) => l.lineId),
  )
}

export async function recordCreditNote(
  ctx: Ctx,
  note: CreditNoteDocument,
  staffId: string | null,
): Promise<void> {
  const original = await ctx.tx
    .selectFrom('insights.sale')
    .select(['staffId', 'tableName'])
    .where('id', '=', note.invoiceId)
    .executeTakeFirst()
  await ctx.tx
    .insertInto('insights.sale')
    .values({
      id: note.id,
      companyId: ctx.companyId,
      branchId: note.branchId,
      doc: 'credit_note',
      invoiceId: note.invoiceId,
      number: note.number,
      businessDay: note.businessDay,
      issuedAt: note.issuedAt,
      hour: hourOf(note.issuedAt),
      channel: note.channel,
      orderId: note.orderId,
      // A refund takes from the sales of whoever made the sale.
      staffId: original?.staffId ?? staffId,
      tableName: original?.tableName ?? null,
      covers: null,
      reason: note.reason,
      byName: note.issuedByName ?? null,
      ...amounts(note.totals, -1),
    })
    .onConflict((c) => c.column('id').doNothing())
    .execute()
  await insertLines(ctx, note.id, note, note.lines, -1)
}

export async function recordRefunds(ctx: Ctx, refunds: readonly BillRefund[]): Promise<void> {
  if (refunds.length === 0) return
  await ctx.tx
    .insertInto('insights.tender')
    .values(
      refunds.map((r) => ({
        id: stableId(ctx.companyId, 'refund', r.refundId),
        companyId: ctx.companyId,
        branchId: r.branchId,
        sourceType: 'refund',
        sourceId: r.refundId,
        businessDay: r.businessDay,
        method: r.method,
        amountFils: -r.amountFils,
        tipFils: -r.tipFils,
      })),
    )
    .onConflict((c) => c.doNothing())
    .execute()
}

/** A tip added after the sale: its invoice does not carry it. */
export async function recordAddedTips(ctx: Ctx, tips: readonly AddedTip[]): Promise<void> {
  if (tips.length === 0) return
  await ctx.tx
    .insertInto('insights.tender')
    .values(
      tips.map((tip) => ({
        id: stableId(ctx.companyId, 'tip', tip.paymentId),
        companyId: ctx.companyId,
        branchId: tip.branchId,
        // Part of the sale it was written for, and kept under the payment that carries it.
        sourceType: 'sale',
        sourceId: tip.paymentId,
        businessDay: tip.businessDay,
        method: tip.method,
        amountFils: 0,
        tipFils: tip.tipFils,
      })),
    )
    .onConflict((c) => c.doNothing())
    .execute()
}

export interface CostedLine {
  branchId: string
  businessDay: string
  menuItemId: string | null
  name: string
  netFils: number
  costFils: number
  incomplete: boolean
}

/** Records what lines cost and what came back. A set and its dishes share one line id. */
export async function recordCosts(
  ctx: Ctx,
  costs: readonly SaleCost[],
  returns: readonly SaleReturn[] = [],
): Promise<CostedLine[]> {
  const byDish = new Map<string, SaleCost>()
  for (const cost of costs) {
    const key = `${cost.lineId}/${cost.menuItemId}`
    const sum = byDish.get(key)
    byDish.set(key, {
      ...cost,
      costFils: (sum?.costFils ?? 0) + cost.costFils,
      incomplete: (sum?.incomplete ?? false) || cost.incomplete,
    })
  }
  const rows = [
    ...[...byDish.values()].map((c) => ({
      id: stableId(ctx.companyId, 'cost', c.lineId, String(c.menuItemId)),
      companyId: ctx.companyId,
      branchId: c.branchId,
      businessDay: c.businessDay,
      lineId: c.lineId,
      part: c.part,
      menuItemId: c.menuItemId,
      channel: c.channel,
      costFils: c.costFils,
      incomplete: c.incomplete,
    })),
    ...returns.map((r) => ({
      id: stableId(ctx.companyId, 'return', r.eventId),
      companyId: ctx.companyId,
      branchId: r.branchId,
      businessDay: r.businessDay,
      lineId: null,
      part: 0,
      menuItemId: null,
      channel: null,
      costFils: -r.valueFils,
      incomplete: false,
    })),
  ]
  if (rows.length === 0) return []
  await ctx.tx
    .insertInto('insights.cost')
    .values(rows)
    .onConflict((c) =>
      c.column('id').doUpdateSet((eb) => ({
        costFils: eb.ref('excluded.costFils'),
        incomplete: eb.ref('excluded.incomplete'),
      })),
    )
    .execute()
  return settleCost(
    ctx,
    costs.map((c) => c.lineId),
  )
}

/**
 * Gives each invoice line its share of what its order line cost. The sale and the cost arrive in either order, so this
 * runs after both. Returns the lines that have a cost now.
 */
export async function settleCost(ctx: Ctx, lineIds: readonly string[]): Promise<CostedLine[]> {
  const ids = [...new Set(lineIds)].sort()
  if (ids.length === 0) return []
  await sql`select pg_advisory_xact_lock(hashtextextended(${ctx.companyId} || ':insights.line:' || id, 0))
    from unnest(${ids}::text[]) with ordinality as t(id, n) order by n`.execute(ctx.tx)
  const costs = await ctx.tx
    .selectFrom('insights.cost')
    .select([
      'lineId',
      (eb) => eb.fn.sum<string>('costFils').as('costFils'),
      (eb) => eb.fn<boolean>('bool_or', ['incomplete']).as('incomplete'),
    ])
    .where('lineId', 'in', ids)
    .groupBy('lineId')
    .execute()
  if (costs.length === 0) return []
  const lines = await ctx.tx
    .selectFrom('insights.saleLine as l')
    .innerJoin('insights.sale as s', 's.id', 'l.saleId')
    .select([
      'l.id',
      'l.lineId',
      'l.branchId',
      'l.businessDay',
      'l.menuItemId',
      'l.name',
      'l.netFils',
      'l.qty',
      'l.costFils',
      'l.costed',
    ])
    .where(
      'l.lineId',
      'in',
      costs.map((c) => c.lineId as string),
    )
    .where('s.doc', '=', 'invoice')
    // A replacement takes the cost only of lines no earlier invoice has.
    .where((eb) =>
      eb.or([
        eb('s.replacesInvoiceId', 'is', null),
        eb.not(
          eb.exists(
            eb
              .selectFrom('insights.saleLine as earlier')
              .select('earlier.id')
              .whereRef('earlier.saleId', '=', 's.replacesInvoiceId')
              .whereRef('earlier.lineId', '=', 'l.lineId'),
          ),
        ),
      ]),
    )
    .orderBy('s.issuedAt')
    .orderBy('s.id')
    .orderBy('l.position')
    .execute()
  const byLine = Map.groupBy(lines, (l) => l.lineId)
  const changed: { id: string; costFils: number; incomplete: boolean }[] = []
  const costed: CostedLine[] = []
  for (const cost of costs) {
    const sold = byLine.get(cost.lineId as string) ?? []
    const shares = shareCost(
      Number(cost.costFils),
      sold.map((l) => l.qty),
    )
    sold.forEach((line, i) => {
      const costFils = shares[i] ?? 0
      if (!line.costed || line.costFils !== costFils) {
        changed.push({ id: line.id, costFils, incomplete: cost.incomplete })
        costed.push({ ...line, costFils, incomplete: cost.incomplete })
      }
    })
  }
  if (changed.length > 0) {
    await sql`update insights.sale_line as l set cost_fils = v.cost, costed = true, incomplete = v.incomplete
      from unnest(${changed.map((c) => c.id)}::uuid[], ${changed.map((c) => c.costFils)}::bigint[],
        ${changed.map((c) => c.incomplete)}::boolean[]) as v(id, cost, incomplete)
      where l.id = v.id`.execute(ctx.tx)
  }
  return costed
}
