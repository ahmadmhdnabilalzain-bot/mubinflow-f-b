import { buildApp } from '../../apps/api/src/app.ts'
import { SYSTEM_ACTOR } from '../../apps/api/src/platform/actor.ts'
import { loadConfig } from '../../apps/api/src/platform/config.ts'
import { runAs } from '../../apps/api/src/platform/http.ts'
import { seedTables } from '../../apps/api/test/floor-fixture.ts'
import { seedNightMenu } from '../../apps/api/test/night-fixture.ts'

/** A menu with a bottle and the two open-price dishes of a night, and tables, straight into the database. */
export async function stockNightVenue(
  company: { companyId: string; branchId: string },
  url = `postgres://mubinflow_app:mubinflow_app@${process.env.MF_TEST_PG_HOST ?? 'localhost:5432'}/${process.env.MF_E2E_DB ?? 'mubinflow_e2e'}`,
) {
  const app = await buildApp(loadConfig({ ...process.env, MF_DATABASE_URL: url, MF_LOG_LEVEL: 'silent' }))
  const direct = {
    as: <T>(_: unknown, work: Parameters<typeof runAs<T>>[2]) =>
      runAs(app.services, { ...company, actor: SYSTEM_ACTOR }, work),
  }
  try {
    const menu = await seedNightMenu(direct as never, company as never)
    const tables = await seedTables(direct, company)
    // Side by side, as in a room: the fixture leaves them all in one spot.
    await direct.as(company, async (ctx) => {
      for (const [i, id] of Object.values(tables).entries()) {
        await ctx.tx
          .updateTable('floor.diningTable')
          .set({ x: 20 + (i % 4) * 140, y: 20 + Math.floor(i / 4) * 140, width: 90, height: 90 })
          .where('id', '=', id)
          .execute()
      }
    })
    return { menu, tables }
  } finally {
    await app.close()
  }
}
