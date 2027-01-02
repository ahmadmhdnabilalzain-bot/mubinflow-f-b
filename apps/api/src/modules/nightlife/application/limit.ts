import type { Ctx } from '../../../platform/context.ts'

/** What one person has given away on one night, and the lock that keeps two screens from giving it twice. */
export const ofPerson = (ctx: Ctx, day: string, userId: string | null) =>
  ctx.tx
    .selectFrom('nightlife.comp')
    .select(['kind', 'valueFils'])
    .where('branchId', '=', ctx.branch)
    .where('businessDate', '=', day)
    .where('userId', userId === null ? 'is' : '=', userId)
    .execute()

export const givenFils = (rows: Awaited<ReturnType<typeof ofPerson>>) =>
  rows.reduce((sum, r) => sum + Number(r.valueFils ?? 0), 0)

export const usedBy = async (ctx: Ctx, day: string, userId: string | null) =>
  givenFils(await ofPerson(ctx, day, userId))

export const lockLimit = (ctx: Ctx, day: string, userId: string | null = ctx.actor.id) =>
  ctx.lock(`nightlife.comp:${userId}:${day}`)
