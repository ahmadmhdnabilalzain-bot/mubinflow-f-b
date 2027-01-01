import type { Ctx } from './context.ts'
import type { Tx } from './db.ts'
import type { Services } from './services.ts'

/** True on a venue server that works together with a cloud. It is in charge of its own branch only. */
export async function followsCloud(tx: Tx, services: Services): Promise<boolean> {
  if (services.config.nodeKind !== 'venue') return false
  const cloud = await tx
    .selectFrom('platform.syncPeer')
    .select('id')
    .where('kind', '=', 'cloud')
    .where('revokedAt', 'is', null)
    .executeTakeFirst()
  return cloud !== undefined
}

/** Whether this server, and not another one, does the work of a branch. */
export const isInCharge = (
  branch: { runMode: string; nodeId: string | null },
  services: Services,
  linked: boolean,
): boolean => (linked ? branch.nodeId === services.nodeId : branch.runMode === 'cloud')

/** For handlers that put something right after sync: only the server in charge of the branch may do it. */
export async function runsThisBranch(ctx: Ctx): Promise<boolean> {
  const branch = await ctx.tx
    .selectFrom('identity.branch')
    .select(['runMode', 'nodeId'])
    .where('id', '=', ctx.branch)
    .executeTakeFirst()
  return branch !== undefined && isInCharge(branch, ctx.services, await followsCloud(ctx.tx, ctx.services))
}
