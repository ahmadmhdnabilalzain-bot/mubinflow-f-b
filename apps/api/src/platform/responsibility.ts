import type { Ctx } from './context.ts'
import { withSystem } from './db.ts'
import type { Services } from './services.ts'

/** True on a venue server that works together with a cloud. It is in charge of its own branch only. */
export async function followsCloud(services: Services): Promise<boolean> {
  if (services.config.nodeKind !== 'venue') return false
  const cloud = await withSystem(services.side, (tx) =>
    tx
      .selectFrom('platform.syncPeer')
      .select('id')
      .where('kind', '=', 'cloud')
      .where('revokedAt', 'is', null)
      .executeTakeFirst(),
  )
  return cloud !== undefined
}

/** For figures of the whole company that must be worked out in one place: the cloud, or a venue on its own. */
export const runsCompanyWork = async (ctx: Ctx): Promise<boolean> => !(await followsCloud(ctx.services))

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
  return branch !== undefined && isInCharge(branch, ctx.services, await followsCloud(ctx.services))
}

/**
 * The branches whose work this server does. For handlers that change records of every branch, such as forgetting a guest:
 * only the server in charge of a branch may change that branch's records.
 */
export async function branchesRunHere(ctx: Ctx): Promise<string[]> {
  const linked = await followsCloud(ctx.services)
  const branches = await ctx.tx
    .selectFrom('identity.branch')
    .select(['id', 'runMode', 'nodeId'])
    .where('deletedAt', 'is', null)
    .execute()
  return branches.filter((b) => isInCharge(b, ctx.services, linked)).map((b) => b.id)
}
