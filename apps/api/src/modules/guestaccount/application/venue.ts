import { z } from 'zod'
import { SYSTEM_ACTOR } from '../../../platform/actor.ts'
import type { Ctx } from '../../../platform/context.ts'
import { withSystem } from '../../../platform/db.ts'
import { type PublicCtx, runAs } from '../../../platform/http.ts'
import { getBranch } from '../../identity/index.ts'
import { publishedPage } from '../../publicpage/index.ts'

import { signedOut } from './errors.ts'

const GUEST = { ...SYSTEM_ACTOR, kind: 'guest' as const, name: 'Guest account' }

/** Runs work in the company and branch whose public page the guest came from. */
export async function atVenue<T>(
  ctx: PublicCtx,
  slug: string,
  work: (inside: Ctx) => Promise<T>,
): Promise<T> {
  const page = await publishedPage(ctx.services, slug)
  return runAs(ctx.services, { ...page, actor: GUEST }, work)
}

/**
 * Runs work in one branch of the company a sign-in belongs to. A branch of another company is not found, and the
 * sign-in itself is checked by the work.
 */
export async function atSignedInBranch<T>(
  ctx: PublicCtx,
  session: string,
  branchId: string,
  work: (inside: Ctx) => Promise<T>,
): Promise<T> {
  const id = z.uuid().safeParse(session.split('.')[0])
  const row = id.success
    ? await withSystem(ctx.services.db, (tx) =>
        tx
          .selectFrom('guestaccount.session')
          .select('companyId')
          .where('id', '=', id.data)
          .executeTakeFirst(),
      )
    : undefined
  if (!row) throw signedOut()
  return runAs(ctx.services, { companyId: row.companyId, branchId, actor: GUEST }, async (inside) => {
    await getBranch(inside)
    return work(inside)
  })
}
