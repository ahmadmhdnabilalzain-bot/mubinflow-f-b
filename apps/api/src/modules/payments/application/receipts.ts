import type { PaidBill, PaymentMethod, ReceiptDocument } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { notFound } from '../../../platform/errors.ts'
import { getInvoice, markPrinted, receiptDocument } from '../../tax/index.ts'

/** Notes which invoice a bill ended in, so that it can be found again. */
export async function saveReceipt(ctx: Ctx, checkId: string, invoiceId: string): Promise<void> {
  const { invoice } = await getInvoice(ctx, invoiceId)
  await ctx.tx
    .insertInto('payments.receipt')
    .values({
      id: invoiceId,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      checkId,
      number: invoice.number,
      totalFils: invoice.totals.totalFils,
      businessDay: invoice.businessDay,
      at: ctx.now.toISOString(),
    })
    .onConflict((c) => c.column('id').doNothing())
    .execute()
}

/** The bill an invoice was paid for. An invoice that replaced another, to name the buyer, follows it back. */
export async function checkOfInvoice(ctx: Ctx, invoiceId: string): Promise<string> {
  const id = await tillCheckOf(ctx, invoiceId)
  if (!id) throw notFound('Invoice')
  return id
}

/** The bill an invoice was paid on at the till, or null for an invoice made elsewhere, such as for an event. */
export async function tillCheckOf(ctx: Ctx, invoiceId: string): Promise<string | null> {
  let id: string | null | undefined = invoiceId
  while (id) {
    const found: { checkId: string } | undefined = await ctx.tx
      .selectFrom('payments.receipt')
      .select('checkId')
      .where('id', '=', id)
      .where('branchId', '=', ctx.branch)
      .executeTakeFirst()
    if (found) return found.checkId
    id = (await getInvoice(ctx, id)).invoice.replacesInvoiceId
  }
  return null
}

export async function sales(
  ctx: Ctx,
  page: { cursor?: string | undefined; limit: number; search?: string | undefined },
): Promise<{ items: PaidBill[]; nextCursor: string | null }> {
  let query = ctx.tx
    .selectFrom('payments.receipt')
    .select(['id', 'checkId', 'number', 'totalFils', 'at'])
    .where('branchId', '=', ctx.branch)
    .where((eb) =>
      eb.not(
        eb.exists(
          eb
            .selectFrom('payments.reopenedInvoice as o')
            .select('o.id')
            .whereRef('o.id', '=', 'payments.receipt.id'),
        ),
      ),
    )
    .orderBy('at', 'desc')
    .orderBy('id', 'desc')
    .limit(page.limit + 1)
  if (page.cursor)
    query = query.where(
      sql<boolean>`(at, id) < (select at, id from payments.receipt where id = ${page.cursor})`,
    )
  if (page.search) {
    const like = `%${page.search.replace(/[%_\\]/g, '\\$&')}%`
    query = query.where(
      sql<boolean>`(number ilike ${like} or to_char(total_fils / 100.0, 'FM999999990.00') = ${page.search})`,
    )
  }
  const rows = await query.execute()
  const shown = rows.slice(0, page.limit)
  const checks = shown.map((r) => r.checkId)
  const paid = checks.length
    ? await ctx.tx
        .selectFrom('payments.payment')
        .select(['id', 'checkId', 'method'])
        .where('checkId', 'in', checks)
        .execute()
    : []
  const back = paid.length
    ? await ctx.tx
        .selectFrom('payments.refund')
        .select(['paymentId', 'amountFils'])
        .where(
          'paymentId',
          'in',
          paid.map((p) => p.id),
        )
        .execute()
    : []
  const items = shown.map((row) => {
    const mine = paid.filter((p) => p.checkId === row.checkId)
    return {
      invoiceId: row.id,
      checkId: row.checkId,
      number: row.number,
      takenAt: row.at,
      totalFils: row.totalFils,
      methods: [...new Set(mine.map((p) => p.method as PaymentMethod))],
      givenBackFils: back
        .filter((b) => mine.some((p) => p.id === b.paymentId))
        .reduce((sum, b) => sum + b.amountFils, 0),
    }
  })
  return { items, nextCursor: rows.length > page.limit ? (shown.at(-1)?.id ?? null) : null }
}

export const receipt = (ctx: Ctx, invoiceId: string): Promise<ReceiptDocument> =>
  receiptDocument(ctx, invoiceId)

export const printed = (ctx: Ctx, documentId: string) => markPrinted(ctx, documentId)
