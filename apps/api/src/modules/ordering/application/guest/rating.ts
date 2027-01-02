import { sql } from 'kysely'
import type { Ctx } from '../../../../platform/context.ts'
import { conflict } from '../../../../platform/errors.ts'
import { addFeedback } from '../../../guests/index.ts'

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

/** Whether this visit or receipt may still answer. */
export async function notRatedYet(ctx: Ctx, about: string): Promise<boolean> {
  const row = await ctx.tx
    .selectFrom('ordering.visitRating')
    .select('id')
    .where('branchId', '=', ctx.branch)
    .where('about', '=', about)
    .executeTakeFirst()
  return row === undefined
}

/**
 * Puts the answer among the guests' feedback, where a poor one tells the manager at once. Once for each visit or
 * receipt.
 */
export async function recordRating(
  ctx: Ctx,
  about: string,
  answer: Answer,
  from: { guestId: string | null; invoiceId: string | null; source: 'table_order' | 'receipt' },
): Promise<{ ok: true }> {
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
  if (!first) throw conflict('already_rated', 'You told us already. Thank you')
  await addFeedback(ctx, { ...answer, ...from })
  return { ok: true }
}
