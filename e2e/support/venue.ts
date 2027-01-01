import { buildApp } from '../../apps/api/src/app.ts'
import { SYSTEM_ACTOR } from '../../apps/api/src/platform/actor.ts'
import { loadConfig } from '../../apps/api/src/platform/config.ts'
import { runAs } from '../../apps/api/src/platform/http.ts'
import { seedTables } from '../../apps/api/test/floor-fixture.ts'
import { seedMenu } from '../../apps/api/test/menu-fixture.ts'

/**
 * Gives a signed-up company a menu and tables, straight into the database: the screens that build them belong to
 * other modules.
 */
export async function stockVenue(
  company: { companyId: string; branchId: string },
  url = `postgres://mubinflow_app:mubinflow_app@${process.env.MF_TEST_PG_HOST ?? 'localhost:5432'}/${process.env.MF_E2E_DB ?? 'mubinflow_e2e'}`,
) {
  const app = await buildApp(loadConfig({ ...process.env, MF_DATABASE_URL: url, MF_LOG_LEVEL: 'silent' }))
  const direct = {
    as: <T>(_: unknown, work: Parameters<typeof runAs<T>>[2]) =>
      runAs(app.services, { ...company, actor: SYSTEM_ACTOR }, work),
  }
  try {
    const menu = await seedMenu(direct as unknown as Parameters<typeof seedMenu>[0], company as never)
    const tables = await seedTables(direct, company)
    return { menu, tables }
  } finally {
    await app.close()
  }
}
