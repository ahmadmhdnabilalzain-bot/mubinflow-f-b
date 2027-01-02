import type { Ctx } from '../../../platform/context.ts'

/** The connected tills and screens of the company, for modules that watch over them. */
export function connectedScreens(ctx: Ctx): Promise<{ id: string; branchId: string; name: string }[]> {
  return ctx.tx
    .selectFrom('identity.device')
    .select(['id', 'branchId', 'name'])
    .where('pairedAt', 'is not', null)
    .where('revokedAt', 'is', null)
    .execute()
}
