import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import type { Ctx } from '../../platform/context.ts'

let t: TestApp
let company: TestCompany
beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
})
afterAll(() => t.close())

const OTHER = '00000000-0000-4000-8000-0000000000aa'
const gate = () => {
  let open = () => {}
  const passed = new Promise<void>((resolve) => {
    open = resolve
  })
  return { open, passed }
}
const blocked = async () => {
  for (let i = 0; i < 200; i++) {
    const { rows } = await t.app.services.pool.query(
      "select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'",
    )
    if (rows.length > 0) return
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error('Nobody had to wait')
}

/** The other server's older version of a brand, as it arrives. */
async function arrives(ctx: Ctx, id: string, name: string): Promise<string | undefined> {
  const data = { id, company_id: ctx.companyId, name, row_version: 1000, row_node: OTHER }
  await sql`select set_config('app.sync_apply', 'on', true), set_config('app.sync_origin', ${OTHER}, true)`.execute(
    ctx.tx,
  )
  const { rows } = await sql<{ outcome: string }>`
    select platform.apply_change('identity.brand', 'INSERT', ${id}::uuid, 1000, ${OTHER}::uuid,
      ${JSON.stringify(data)}::jsonb) as outcome`.execute(ctx.tx)
  return rows[0]?.outcome
}

describe('an older version arrives while a newer one is being written here', () => {
  it.each(['created', 'changed'] as const)('keeps the newer one that was just %s', async (how) => {
    const id = await t.as(company, async (ctx) => {
      const fresh = ctx.newId()
      if (how === 'changed') await arrives(ctx, fresh, 'Old')
      return fresh
    })
    const mayEnd = gate()
    const written = gate()
    const here = t.as(company, async (ctx) => {
      await ctx.tx
        .insertInto('identity.brand')
        .values({ id, companyId: ctx.companyId, name: 'New' })
        .onConflict((c) => c.column('id').doUpdateSet({ name: 'New' }))
        .execute()
      written.open()
      await mayEnd.passed
    })
    await written.passed
    const there = t.as(company, (ctx) => arrives(ctx, id, 'Old'))
    await blocked()
    mayEnd.open()
    await here
    expect(await there).toBe('kept')
    const row = await t.as(company, (ctx) =>
      ctx.tx.selectFrom('identity.brand').select('name').where('id', '=', id).executeTakeFirst(),
    )
    expect(row?.name).toBe('New')
  })
})
