import { openShiftCount } from './modules/payments/index.ts'
import { SYSTEM_ACTOR } from './platform/actor.ts'
import type { Config } from './platform/config.ts'
import { createDatabase, withSystem } from './platform/db.ts'
import { runAs } from './platform/http.ts'
import type { Services } from './platform/services.ts'

/** Whether somebody is selling on this server right now. */
export async function howBusy(config: Config): Promise<{ openShifts: number }> {
  const { db } = createDatabase(config.databaseUrl, 2)
  try {
    const companies = await withSystem(db, (tx) => tx.selectFrom('identity.company').select('id').execute())
    // Only the database is needed to count: no part of the server is started.
    const services = { db, clock: { now: () => new Date() }, config } as unknown as Services
    let openShifts = 0
    for (const { id } of companies) {
      openShifts += await runAs(services, { companyId: id, actor: SYSTEM_ACTOR }, openShiftCount)
    }
    return { openShifts }
  } finally {
    await db.destroy()
  }
}
