import { SYSTEM_ACTOR } from '../../../platform/actor.ts'
import type { Ctx } from '../../../platform/context.ts'
import { withSystem } from '../../../platform/db.ts'
import { notFound } from '../../../platform/errors.ts'
import { type PublicCtx, runAs } from '../../../platform/http.ts'

/*
 * A link a guest is given to something of theirs: a car with the valet, things in the cloakroom. The link says which,
 * and proves that it was given, without anything being stored that would open it.
 */

export type Held = 'nightlife.valet' | 'nightlife.cloak'
const TABLE = { 'nightlife.valet': 'nightlife.valetTicket', 'nightlife.cloak': 'nightlife.cloak' } as const
const WHAT: Record<Held, string> = { 'nightlife.valet': 'Car', 'nightlife.cloak': 'Ticket' }
const SECRET_LENGTH = 16

export async function linkToken(ctx: Ctx, held: Held, id: string): Promise<string> {
  const proof = (await ctx.keyedHash(`${held}:${id}`)).slice(0, SECRET_LENGTH)
  return `${id}.${proof}`
}

/** Runs for a guest in the company of the branch, once their link has been checked. */
export async function forGuest<T>(
  ctx: PublicCtx,
  held: Held,
  branchId: string,
  token: string,
  work: (c: Ctx, id: string) => Promise<T>,
): Promise<T> {
  const [id = ''] = token.split('.')
  if (!/^[0-9a-f-]{36}$/.test(id)) throw notFound(WHAT[held])
  const row = await withSystem(ctx.services.db, (tx) =>
    tx
      .selectFrom(TABLE[held])
      .select('companyId')
      .where('id', '=', id)
      .where('branchId', '=', branchId)
      .executeTakeFirst(),
  )
  if (!row) throw notFound(WHAT[held])
  const actor = { ...SYSTEM_ACTOR, kind: 'guest' as const, name: 'Guest' }
  return runAs(ctx.services, { companyId: row.companyId, branchId, actor }, async (c) => {
    if ((await linkToken(c, held, id)) !== token) throw notFound(WHAT[held])
    return work(c, id)
  })
}
