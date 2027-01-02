import type { SupportAccess, SupportGrant, SupportGrantInput } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { withCompany } from '../../../platform/db.ts'
import { conflict, notFound } from '../../../platform/errors.ts'
import type { Services, SupportLog } from '../../../platform/services.ts'
import { createSession } from '../../../platform/session.ts'
import type { Staff } from './staff-context.ts'

const ok = { ok: true as const }
/** A support session is short even when the grant is long, so a forgotten screen closes. */
const SESSION_HOURS = 2

interface GrantRow {
  id: string
  grantedByName: string
  reason: string | null
  startsAt: string
  expiresAt: string
  endedAt: string | null
}

const toGrant = (row: GrantRow, now: Date): SupportGrant => ({
  id: row.id,
  grantedByName: row.grantedByName,
  reason: row.reason,
  startsAt: row.startsAt,
  expiresAt: row.expiresAt,
  endedAt: row.endedAt,
  active: !row.endedAt && row.expiresAt > now.toISOString(),
})

export const activeGrant = (ctx: Ctx) =>
  ctx.tx
    .selectFrom('operator.supportGrant')
    .selectAll()
    .where('endedAt', 'is', null)
    .where('expiresAt', '>', ctx.now.toISOString())
    .orderBy('expiresAt', 'desc')
    .executeTakeFirst()

export async function supportAccess(ctx: Ctx): Promise<SupportAccess> {
  const grants = await ctx.tx
    .selectFrom('operator.supportGrant')
    .selectAll()
    .orderBy('startsAt', 'desc')
    .limit(50)
    .execute()
  const views = await ctx.tx
    .selectFrom('operator.supportView')
    .select(['id', 'at', 'staffName', 'path'])
    .orderBy('at', 'desc')
    .limit(500)
    .execute()
  return { grants: grants.map((g) => toGrant(g, ctx.now)), views }
}

export async function allowSupport(ctx: Ctx, input: SupportGrantInput): Promise<SupportGrant> {
  const row = await ctx.tx
    .insertInto('operator.supportGrant')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      grantedBy: ctx.actor.id,
      grantedByName: ctx.actor.name,
      reason: input.reason ?? null,
      startsAt: ctx.now.toISOString(),
      expiresAt: new Date(ctx.now.getTime() + input.hours * 3_600_000).toISOString(),
    })
    .returningAll()
    .executeTakeFirstOrThrow()
  await ctx.audit('operator.support_allowed', { details: { hours: input.hours } })
  await ctx.live('operator', { branchId: null })
  return toGrant(row, ctx.now)
}

export async function endSupport(ctx: Ctx, id: string) {
  const ended = await ctx.tx
    .updateTable('operator.supportGrant')
    .set({ endedAt: ctx.now.toISOString(), endedByName: ctx.actor.name })
    .where('id', '=', id)
    .where('endedAt', 'is', null)
    .returning('id')
    .executeTakeFirst()
  if (!ended) throw notFound('Support access')
  // Open support screens stop at their next request.
  await ctx.tx
    .updateTable('platform.session')
    .set({ revokedAt: ctx.now.toISOString() })
    .where('revokedAt', 'is', null)
    .where(sql<boolean>`data ->> 'support' = ${id}`)
    .execute()
  await ctx.audit('operator.support_ended')
  await ctx.live('operator', { branchId: null })
  return ok
}

/** Lets a member of the seller's support in, only while the company's own grant is open. */
export async function openSupportSession(ctx: Ctx, staff: Staff) {
  const grant = await activeGrant(ctx)
  if (!grant) throw conflict('no_support_access', 'The customer has not allowed support access')
  const expiresAt = new Date(
    Math.min(Date.parse(grant.expiresAt), ctx.now.getTime() + SESSION_HOURS * 3_600_000),
  )
  const token = await createSession(ctx.tx, {
    id: ctx.newId(),
    companyId: ctx.companyId,
    kind: 'user',
    subjectId: staff.id,
    data: { support: grant.id },
    expiresAt,
  })
  await ctx.audit('operator.support_entered', { details: { by: staff.name } })
  await ctx.notify({
    kind: 'operator.support_entered',
    params: { name: staff.name },
    link: '/settings/subscription',
    permission: 'operator.grant_support',
    dedupeKey: `operator.support:${grant.id}:${staff.id}`,
  })
  return { token, expiresAt: expiresAt.toISOString() }
}

export function supportLog(services: Services): SupportLog {
  return ({ companyId, actor, path }) =>
    withCompany(services.db, companyId, async (tx) => {
      const now = services.clock.now()
      await tx
        .insertInto('operator.supportView')
        .values({
          id: newId(now.getTime()),
          companyId,
          grantId: actor.data.support as string,
          staffId: actor.id as string,
          staffName: actor.name,
          at: now.toISOString(),
          path,
        })
        .execute()
    })
}
