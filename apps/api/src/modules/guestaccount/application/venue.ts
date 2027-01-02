import { SYSTEM_ACTOR } from '../../../platform/actor.ts'
import type { Ctx } from '../../../platform/context.ts'
import { type PublicCtx, runAs } from '../../../platform/http.ts'
import { publishedPage } from '../../publicpage/index.ts'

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
