import type { Ctx } from './context.ts'
import { type Tx, withSystem } from './db.ts'
import { once } from './remember.ts'
import type { Services } from './services.ts'

/**
 * True on a venue server that works together with a cloud. It is in charge of its own branch only.
 *
 * Whoever already works in a transaction passes it. Asked on a second connection from inside one, as many requests at
 * once as there are connections each waited for the next, and the server stood still until it was restarted.
 */
export async function followsCloud(services: Services, inside?: Tx): Promise<boolean> {
  if (services.config.nodeKind !== 'venue') return false
  const find = (tx: Tx) =>
    tx
      .selectFrom('platform.syncPeer')
      .select('id')
      .where('kind', '=', 'cloud')
      .where('revokedAt', 'is', null)
      .executeTakeFirst()
  return (inside ? await find(inside) : await withSystem(services.side, find)) !== undefined
}

/** For figures of the whole company that must be worked out in one place: the cloud, or a venue on its own. */
export const runsCompanyWork = async (ctx: Ctx): Promise<boolean> =>
  !(await followsCloud(ctx.services, ctx.tx))

/** Whether this server, and not another one, does the work of a branch. */
export const isInCharge = (
  branch: { runMode: string; nodeId: string | null },
  services: Services,
  linked: boolean,
): boolean => (linked ? branch.nodeId === services.nodeId : branch.runMode === 'cloud')

/** For handlers that put something right after sync: only the server in charge of the branch may do it. */
export async function runsThisBranch(ctx: Ctx): Promise<boolean> {
  const branch = await once(ctx.tx, 'identity.branch', `run ${ctx.companyId} ${ctx.branch}`, () =>
    ctx.tx
      .selectFrom('identity.branch')
      .select(['runMode', 'nodeId'])
      .where('id', '=', ctx.branch)
      .executeTakeFirst(),
  )
  return branch !== undefined && isInCharge(branch, ctx.services, await followsCloud(ctx.services, ctx.tx))
}

/**
 * The branches whose work this server does. For handlers that change records of every branch, such as forgetting a guest:
 * only the server in charge of a branch may change that branch's records.
 */
export async function branchesRunHere(ctx: Ctx): Promise<string[]> {
  const linked = await followsCloud(ctx.services, ctx.tx)
  const branches = await ctx.tx
    .selectFrom('identity.branch')
    .select(['id', 'runMode', 'nodeId'])
    .where('deletedAt', 'is', null)
    .execute()
  return branches.filter((b) => isInCharge(b, ctx.services, linked)).map((b) => b.id)
}
