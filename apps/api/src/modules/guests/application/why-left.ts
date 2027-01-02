/** Why a regular stopped coming: one question, sent or asked on the phone, and the answers counted. */
import { randomBytes } from 'node:crypto'
import type { WhyFigures, WhyReason } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { listBranches } from '../../identity/index.ts'
import { questionHash } from './complaint-cases.ts'
import { consentHistory, currentConsent } from './consent.ts'
import { lockGuest, requireGuest } from './profiles.ts'

/** Nobody is asked more often than this. */
const ONCE_IN_DAYS = 180

const since = (ctx: Ctx, days: number) => new Date(ctx.now.getTime() - days * 86_400_000).toISOString()

/** The silence and whose it is, with both held so that two people pressing at once do it once. */
async function slipOf(ctx: Ctx, id: string) {
  const found = await ctx.tx
    .selectFrom('guests.slip')
    .select('guestId')
    .where('id', '=', id)
    .executeTakeFirst()
  if (!found) throw notFound('Record')
  const guest = await requireGuest(ctx, found.guestId)
  await lockGuest(ctx, guest.id)
  const row = await ctx.tx
    .selectFrom('guests.slip')
    .select(['id', 'usualBranchId', 'why'])
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirstOrThrow()
  return { row, guest }
}

/** Which of these guests may be sent the question: they agreed to messages and were not asked lately. */
export async function askable(ctx: Ctx, guestIds: readonly string[]): Promise<Set<string>> {
  if (guestIds.length === 0) return new Set()
  const lately = new Set(
    (
      await ctx.tx
        .selectFrom('guests.slip')
        .select('guestId')
        .where('guestId', 'in', [...guestIds])
        .where('askedAt', '>', since(ctx, ONCE_IN_DAYS))
        .execute()
    ).map((r) => r.guestId),
  )
  const may = new Set<string>()
  for (const id of guestIds) {
    if (lately.has(id)) continue
    const { marketing } = currentConsent(await consentHistory(ctx, id))
    if (marketing.some((c) => c === 'whatsapp' || c === 'sms')) may.add(id)
  }
  return may
}

export async function askWhy(ctx: Ctx, slipId: string): Promise<void> {
  const { row, guest } = await slipOf(ctx, slipId)
  if (row.why) throw conflict('why_known', 'Their answer is already written down')
  if (!(await askable(ctx, [guest.id])).has(guest.id)) {
    throw invalid('why_may_not_ask', 'They did not agree to messages, or were asked in the last half year')
  }
  const token = randomBytes(18).toString('base64url')
  await ctx.tx
    .updateTable('guests.slip')
    .set({ askedAt: ctx.now.toISOString(), questionHash: questionHash(token) })
    .where('id', '=', row.id)
    .execute()
  const branch = row.usualBranchId ?? ctx.branchId ?? (await listBranches(ctx))[0]?.id
  if (!branch) throw notFound('Branch')
  await ctx.inBranch(branch).emit('guests.question_for_guest', {
    guestId: guest.id,
    kind: 'why_left',
    link: `${ctx.services.guestUrl()}/ask/${token}`,
    key: `why:${row.id}`,
  })
  await ctx.audit('guests.why_asked', { entity: 'guest', entityId: guest.id })
  await ctx.live('guests', { id: guest.id, branchId: null })
}

export async function writeWhy(
  ctx: Ctx,
  slipId: string,
  input: { why: WhyReason; comment?: string | null | undefined },
): Promise<void> {
  const { row, guest } = await slipOf(ctx, slipId)
  await ctx.tx
    .updateTable('guests.slip')
    .set({
      why: input.why,
      whyComment: input.comment || null,
      whyAt: ctx.now.toISOString(),
      whyBy: ctx.actor.name,
    })
    .where('id', '=', row.id)
    .execute()
  await ctx.audit('guests.why_written', { entity: 'guest', entityId: guest.id, details: { why: input.why } })
  await ctx.live('guests', { id: guest.id, branchId: null })
}

export async function whyFigures(ctx: Ctx): Promise<WhyFigures> {
  const year = since(ctx, 365)
  const rows = await ctx.tx
    .selectFrom('guests.slip')
    .select(['why', sql<number>`count(*)::int`.as('count')])
    .where('companyId', '=', ctx.companyId)
    .where((eb) => eb.or([eb('askedAt', '>', year), eb('whyAt', '>', year)]))
    .groupBy('why')
    .execute()
  const reasons = rows
    .flatMap((r) => (r.why ? [{ reason: r.why as WhyReason, count: r.count }] : []))
    .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason))
  return {
    asked: rows.reduce((sum, r) => sum + r.count, 0),
    answered: reasons.reduce((sum, r) => sum + r.count, 0),
    reasons,
  }
}
