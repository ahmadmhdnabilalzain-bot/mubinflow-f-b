import { sql } from 'kysely'
import type { Ctx } from '../../../../platform/context.ts'
import { conflict } from '../../../../platform/errors.ts'
import { addFeedback } from '../../../guests/index.ts'
import { guestSettings } from './visit.ts'

export interface Answer {
  rating: number
  comment?: string | undefined
}

/**
 * Whether the visit is over and can be rated: paid, and the food had. At a table people pay after eating. Online and
 * at a kiosk they may pay before it is cooked, so there it must have been handed out, or be an hour in the kitchen.
 */
export async function visitOver(ctx: Ctx, orderId: string): Promise<boolean> {
  const order = await ctx.tx
    .selectFrom('ordering.guestOrder')
    .select(['status', 'channel'])
    .where('id', '=', orderId)
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()
  if (order?.status !== 'closed') return false
  if (order.channel !== 'web' && order.channel !== 'kiosk') return true
  const anHourAgo = new Date(ctx.now.getTime() - 3_600_000).toISOString()
  const coming = await ctx.tx
    .selectFrom('ordering.ticket')
    .select('id')
    .where('orderId', '=', orderId)
    .where('state', '!=', 'served')
    .where((eb) => eb.or([eb('firedAt', 'is', null), eb('firedAt', '>', anHourAgo)]))
    .executeTakeFirst()
  return coming === undefined
}

/**
 * The same evening is known by more than one name: the phone that ordered, and the receipt of what it paid. These are
 * all of them, so that one answer under any name is the answer.
 */
export async function visitNames(ctx: Ctx, visit: { id: string; orderId: string | null }): Promise<string[]> {
  if (!visit.orderId) return [visit.id]
  const checks = await ctx.tx
    .selectFrom('ordering.guestCheck')
    .select(['id', 'invoiceId'])
    .where('orderId', '=', visit.orderId)
    .where('invoiceId', 'is not', null)
    .execute()
  const names = [visit.id]
  for (const check of checks) {
    const payers = await phonesThatPaid(ctx, check.id)
    // A bill another phone paid is that phone's receipt.
    if (payers.length === 0 || payers.includes(visit.id)) names.push(check.invoiceId as string)
  }
  return names
}

export async function receiptNames(ctx: Ctx, invoiceId: string): Promise<string[]> {
  const check = await ctx.tx
    .selectFrom('ordering.guestCheck')
    .select('id')
    .where('invoiceId', '=', invoiceId)
    .executeTakeFirst()
  return [invoiceId, ...(check ? await phonesThatPaid(ctx, check.id) : [])]
}

async function phonesThatPaid(ctx: Ctx, checkId: string): Promise<string[]> {
  const paid = await ctx.tx
    .selectFrom('ordering.checkPayment')
    .select('paymentId')
    .where('checkId', '=', checkId)
    .execute()
  if (paid.length === 0) return []
  const visits = await ctx.tx
    .selectFrom('ordering.guestVisit')
    .select('id')
    .where('branchId', '=', ctx.branch)
    .where(sql<boolean>`payment_ids && array[${sql.join(paid.map((p) => p.paymentId))}]::uuid[]`)
    .execute()
  return visits.map((v) => v.id)
}

/** Whether nothing was answered yet under any of these names. */
export async function notRatedYet(ctx: Ctx, names: readonly string[]): Promise<boolean> {
  const row = await ctx.tx
    .selectFrom('ordering.visitRating')
    .select('id')
    .where('branchId', '=', ctx.branch)
    .where('about', 'in', [...names])
    .executeTakeFirst()
  return row === undefined
}

/**
 * Puts the answer among the guests' feedback, where a poor one tells the manager at once. Once for each visit,
 * whichever page it comes from.
 */
export async function recordRating(
  ctx: Ctx,
  names: readonly string[],
  answer: Answer,
  from: { guestId: string | null; invoiceId: string | null; source: 'table_order' | 'receipt' },
): Promise<{ ok: true; reviewUrl: string | null }> {
  // Two pages pressed at once wait for one another.
  await ctx.lock(`ordering.rating:${ctx.branch}`)
  const again = () => conflict('already_rated', 'You told us already. Thank you')
  if (!(await notRatedYet(ctx, names))) throw again()
  for (const about of names) {
    const first = await ctx.tx
      .insertInto('ordering.visitRating')
      .values({
        id: sql<string>`platform.stable_id(${ctx.companyId}::text, ${ctx.branch}::text, 'rating', ${about})`,
        companyId: ctx.companyId,
        branchId: ctx.branch,
        about,
        at: ctx.now.toISOString(),
      })
      .onConflict((c) => c.doNothing())
      .returning('id')
      .executeTakeFirst()
    if (!first) throw again()
  }
  await addFeedback(ctx, { ...answer, ...from })
  const { reviewUrl, reviewFor } = await guestSettings(ctx)
  return { ok: true, reviewUrl: reviewFor === 'everyone' || answer.rating >= 4 ? reviewUrl : null }
}
