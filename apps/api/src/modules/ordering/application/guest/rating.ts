import { sql } from 'kysely'
import type { Ctx } from '../../../../platform/context.ts'
import { conflict } from '../../../../platform/errors.ts'
import { addFeedback } from '../../../guests/index.ts'

export interface Answer {
  rating: number
  comment?: string | undefined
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
