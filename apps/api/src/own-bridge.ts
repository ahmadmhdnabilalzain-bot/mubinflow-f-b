import { createDevice } from './modules/identity/index.ts'
import { linkedBranch } from './modules/sync/index.ts'
import { SYSTEM_ACTOR } from './platform/actor.ts'
import type { Config } from './platform/config.ts'
import { createDatabase, withSystem } from './platform/db.ts'
import { runAs } from './platform/http.ts'
import type { Services } from './platform/services.ts'

/** What the bridge of the server itself is called among the branch's devices. */
export const OWN_BRIDGE = 'This computer'

/**
 * A pairing code for the venue server's own bridge, so that nobody types one. Null when there is no restaurant yet,
 * when it is not clear which branch this server serves, or when the bridge was connected before: one somebody
 * disconnected stays disconnected.
 */
export async function ownBridgeCode(config: Config): Promise<{ code: string | null }> {
  const nothing = { code: null }
  if (config.nodeKind !== 'venue') return nothing
  const { db } = createDatabase(config.databaseUrl, 2)
  try {
    const companies = await withSystem(db, (tx) => tx.selectFrom('identity.company').select('id').execute())
    const [company] = companies
    if (!company || companies.length > 1) return nothing
    const services = { db, clock: { now: () => new Date() }, config } as unknown as Services
    const as = { companyId: company.id, actor: SYSTEM_ACTOR }
    return await runAs(services, as, async (ctx) => {
      const branches = await ctx.tx
        .selectFrom('identity.branch')
        .select('id')
        .where('deletedAt', 'is', null)
        .where('status', '<>', 'closed')
        .execute()
      const branch =
        (await linkedBranch(ctx))?.branchId ?? (branches.length === 1 ? branches[0]?.id : undefined)
      if (!branch) return nothing
      await ctx.lock('upkeep.own_bridge')
      const before = await ctx.tx
        .selectFrom('identity.device')
        .select(['id', 'pairedAt', 'revokedAt'])
        .where('branchId', '=', branch)
        .where('kind', '=', 'bridge')
        .where('name', '=', OWN_BRIDGE)
        .execute()
      if (before.some((d) => d.pairedAt !== null || d.revokedAt !== null)) return nothing
      // A code that was made and never used is replaced, not added to.
      for (const { id } of before) await ctx.tx.deleteFrom('identity.device').where('id', '=', id).execute()
      const { pairingCode } = await createDevice(ctx.inBranch(branch), { name: OWN_BRIDGE, kind: 'bridge' })
      return { code: pairingCode }
    })
  } finally {
    await db.destroy()
  }
}
