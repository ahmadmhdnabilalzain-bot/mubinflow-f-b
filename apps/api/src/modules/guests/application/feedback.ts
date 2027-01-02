import type { Feedback } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { notFound } from '../../../platform/errors.ts'
import { resolveGuest } from './profiles.ts'

export async function addFeedback(
  ctx: Ctx,
  input: {
    guestId?: string | null | undefined
    rating: number
    comment?: string | null | undefined
    source: string
    invoiceId?: string | null | undefined
  },
): Promise<void> {
  const guest = input.guestId ? await resolveGuest(ctx, input.guestId) : null
  const id = ctx.newId()
  await ctx.tx
    .insertInto('guests.feedback')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      guestId: guest?.id ?? null,
      invoiceId: input.invoiceId ?? null,
      rating: input.rating,
      comment: input.comment || null,
      source: input.source,
      at: ctx.now.toISOString(),
    })
    .execute()
  // A bad visit can still be put right if someone hears of it now.
  if (input.rating <= 2) {
    await ctx.notify({
      kind: guest ? 'guests.bad_feedback_from' : 'guests.bad_feedback',
      severity: 'warning',
      permission: 'guests.view',
      params: { count: input.rating, ...(guest ? { name: guest.name } : {}) },
      link: '/guests/feedback',
      dedupeKey: `guests:feedback:${guest?.id ?? 'someone'}:${id}`,
    })
  }
  await ctx.live('guests', { branchId: null })
}

/** The branches whose feedback this person looks after, or null for all of them. */
function branchesSeen(ctx: Ctx): string[] | null {
  if (ctx.actor.kind === 'system' || ctx.actor.everywhere.has('guests.view')) return null
  return [...ctx.actor.byBranch].filter(([, held]) => held.has('guests.view')).map(([id]) => id)
}

export async function listFeedback(ctx: Ctx, show: 'open' | 'all') {
  const seen = branchesSeen(ctx)
  let query = ctx.tx
    .selectFrom('guests.feedback as f')
    .leftJoin('guests.guest as g', 'g.id', 'f.guestId')
    .select([
      'f.id',
      'f.branchId',
      'f.guestId',
      'g.name as guestName',
      'f.rating',
      'f.comment',
      'f.source',
      'f.at',
      'f.handledNote',
      'f.handledBy',
      'f.handledAt',
    ])
    .where('f.companyId', '=', ctx.companyId)
    .orderBy('f.at', 'desc')
    .limit(200)
  // Open: poor ratings nobody has answered yet.
  if (show === 'open') query = query.where('f.handledAt', 'is', null).where('f.rating', '<=', 3)
  if (seen) query = query.where('f.branchId', 'in', seen)
  const items = (await query.execute()) as Feedback[]
  let figures = ctx.tx
    .selectFrom('guests.feedback')
    .select([sql<string | null>`avg(rating)`.as('average'), sql<number>`count(*)::int`.as('count')])
    .where('companyId', '=', ctx.companyId)
    .where('at', '>', new Date(ctx.now.getTime() - 90 * 86_400_000).toISOString())
  if (seen) figures = figures.where('branchId', 'in', seen)
  const stats = await figures.executeTakeFirstOrThrow()
  return {
    items,
    average: stats.average === null ? null : Math.round(Number(stats.average) * 10) / 10,
    count: stats.count,
  }
}

export async function handleFeedback(ctx: Ctx, id: string, note: string): Promise<void> {
  const seen = branchesSeen(ctx)
  let update = ctx.tx
    .updateTable('guests.feedback')
    .set({ handledNote: note, handledBy: ctx.actor.name, handledAt: ctx.now.toISOString() })
    .where('id', '=', id)
  if (seen) update = update.where('branchId', 'in', seen)
  const row = await update.returning('id').executeTakeFirst()
  if (!row) throw notFound('Feedback')
  await ctx.audit('guests.feedback_handled', { entity: 'feedback', entityId: id })
  await ctx.live('guests', { branchId: null })
}
