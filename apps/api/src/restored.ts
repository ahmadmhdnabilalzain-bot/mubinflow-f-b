import { sql } from 'kysely'
import { buildApp } from './app.ts'
import { startSeriesAfterRestore } from './modules/tax/index.ts'
import { SYSTEM_ACTOR } from './platform/actor.ts'
import type { Config } from './platform/config.ts'
import { withSystem } from './platform/db.ts'
import { runAs } from './platform/http.ts'
import type { Clock } from './platform/services.ts'

/**
 * Makes a database fit for use after a backup was put back into it. Runs before the server starts.
 * Venue servers that kept working after the backup know more than this database now. They are asked to send everything
 * they hold as soon as they connect. Returns their names.
 */
export async function afterRestore(config: Config, options: { clock?: Clock } = {}): Promise<string[]> {
  const app = await buildApp(config, options)
  try {
    const { services } = app
    const { companies, peers } = await withSystem(services.db, async (tx) => ({
      companies: await tx.selectFrom('identity.company').select('id').execute(),
      peers: await tx
        .selectFrom('platform.syncPeer')
        .select(['name', 'kind'])
        .where('revokedAt', 'is', null)
        .where('state', 'not in', ['waiting', 'replaced'])
        .execute(),
    }))
    if (peers.some((p) => p.kind === 'cloud')) {
      throw new Error(
        'This server works together with the cloud, which has everything. Connect it again as a new server instead.',
      )
    }
    for (const { id } of companies) {
      await runAs(services, { companyId: id, actor: SYSTEM_ACTOR }, async (ctx) => {
        await startSeriesAfterRestore(ctx)
        await ctx.audit('sync.backup_restored', {})
      })
    }
    await withSystem(services.db, (tx) =>
      tx
        .updateTable('platform.syncPeer')
        .set({ recoverId: sql<string>`gen_random_uuid()`, ackedPosition: 0 })
        .where('kind', '=', 'venue')
        .where('revokedAt', 'is', null)
        .where('state', 'not in', ['waiting', 'replaced'])
        .execute(),
    )
    return peers.map((p) => p.name)
  } finally {
    await app.close()
  }
}
