import { addDays } from '@mubinflow/core'
import { buildApp } from '../../apps/api/src/app.ts'
import { SYSTEM_ACTOR } from '../../apps/api/src/platform/actor.ts'
import { loadConfig } from '../../apps/api/src/platform/config.ts'
import { json } from '../../apps/api/src/platform/db.ts'
import { runAs } from '../../apps/api/src/platform/http.ts'
import { seedTables } from '../../apps/api/test/floor-fixture.ts'
import { seedMenu } from '../../apps/api/test/menu-fixture.ts'

/**
 * Gives a signed-up company a menu and tables, straight into the database: the screens that build them belong to
 * other modules.
 */
const DATABASE = `postgres://mubinflow_app:mubinflow_app@${process.env.MF_TEST_PG_HOST ?? 'localhost:5432'}/${process.env.MF_E2E_DB ?? 'mubinflow_e2e'}`

/** The number a scale or a scanner knows a menu item by. */
export async function giveBarcode(
  company: { companyId: string; branchId: string },
  itemId: string,
  barcode: string,
) {
  const app = await buildApp(
    loadConfig({ ...process.env, MF_DATABASE_URL: DATABASE, MF_LOG_LEVEL: 'silent' }),
  )
  try {
    await runAs(app.services, { ...company, actor: SYSTEM_ACTOR }, (ctx) =>
      ctx.tx.updateTable('catalog.item').set({ barcode }).where('id', '=', itemId).execute(),
    )
  } finally {
    await app.close()
  }
}

/** As a version without the address check could leave a bill: the company on it, no address. */
export async function dropBuyerAddress(
  company: { companyId: string; branchId: string },
  checkId: string,
  buyer: { name: string; trn: string },
) {
  const app = await buildApp(
    loadConfig({ ...process.env, MF_DATABASE_URL: DATABASE, MF_LOG_LEVEL: 'silent' }),
  )
  try {
    await runAs(app.services, { ...company, actor: SYSTEM_ACTOR }, (ctx) =>
      ctx.tx
        .updateTable('ordering.guestCheck')
        .set({ buyer: json(buyer) })
        .where('id', '=', checkId)
        .execute(),
    )
  } finally {
    await app.close()
  }
}

/** As if the plan had been bought weeks ago: its month ends on the given day. */
export async function endPlanMonth(company: { companyId: string; branchId: string }, periodEnd: string) {
  const app = await buildApp(
    loadConfig({ ...process.env, MF_DATABASE_URL: DATABASE, MF_LOG_LEVEL: 'silent' }),
  )
  try {
    await runAs(app.services, { ...company, actor: SYSTEM_ACTOR }, (ctx) =>
      ctx.tx.updateTable('guests.subscription').set({ periodEnd }).execute(),
    )
  } finally {
    await app.close()
  }
}

export async function stockVenue(company: { companyId: string; branchId: string }, url = DATABASE) {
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

/** A dish with nothing to choose, which the menu fixture has none of. */
export async function addSimpleDish(
  company: { companyId: string; branchId: string },
  menu: { brandId: string; sectionId: string },
  dish: { name: string; nameAr: string; priceFils: number },
): Promise<void> {
  const app = await buildApp(
    loadConfig({ ...process.env, MF_DATABASE_URL: DATABASE, MF_LOG_LEVEL: 'silent' }),
  )
  try {
    await runAs(app.services, { ...company, actor: SYSTEM_ACTOR }, async (ctx) => {
      const id = ctx.newId()
      const { companyId } = ctx
      await ctx.tx
        .insertInto('catalog.item')
        .values({ id, companyId, brandId: menu.brandId, type: 'drink', allergensConfirmed: true, ...dish })
        .execute()
      await ctx.tx
        .insertInto('catalog.sectionItem')
        .values({ id: ctx.newId(), companyId, sectionId: menu.sectionId, itemId: id, position: 99 })
        .execute()
    })
  } finally {
    await app.close()
  }
}

/** As if what was used just now had also been used a week before: a journey cannot wait for history. */
export async function useAWeekAgo(company: { companyId: string; branchId: string }, ingredientId: string) {
  const app = await buildApp(
    loadConfig({ ...process.env, MF_DATABASE_URL: DATABASE, MF_LOG_LEVEL: 'silent' }),
  )
  try {
    await runAs(app.services, { ...company, actor: SYSTEM_ACTOR }, async (ctx) => {
      const used = await ctx.tx
        .selectFrom('stock.movement')
        .selectAll()
        .where('ingredientId', '=', ingredientId)
        .where('kind', '=', 'staff_meal')
        .executeTakeFirstOrThrow()
      await ctx.tx
        .insertInto('stock.movement')
        .values({
          ...used,
          id: ctx.newId(),
          sourceId: ctx.newId(),
          businessDay: addDays(used.businessDay, -6),
        })
        .execute()
    })
  } finally {
    await app.close()
  }
}
