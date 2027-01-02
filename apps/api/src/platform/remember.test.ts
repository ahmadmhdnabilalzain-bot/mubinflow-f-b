import { sql } from 'kysely'
import { afterAll, expect, it } from 'vitest'
import { createTestApp } from '../../test/harness.ts'
import { once } from './remember.ts'

const t = await createTestApp()
afterAll(() => t.close())

it('reads a row once, until the transaction writes, locks or rolls back', async () => {
  const company = await t.company()
  await t.as(company, async ({ tx }) => {
    let loads = 0
    const name = () =>
      once(tx, 'identity.branch', company.branchId, async () => {
        loads += 1
        const row = await tx
          .selectFrom('identity.branch')
          .select('name')
          .where('id', '=', company.branchId)
          .executeTakeFirstOrThrow()
        return row.name
      })
    const rename = (to: string) =>
      tx.updateTable('identity.branch').set({ name: to }).where('id', '=', company.branchId).execute()

    const before = await name()
    expect(await name()).toBe(before)
    expect(loads).toBe(1)

    await rename('Marina')
    expect(await name()).toBe('Marina')

    await sql`update identity.branch set name = 'Deira' where id = ${company.branchId}`.execute(tx)
    expect(await name()).toBe('Deira')

    await sql`savepoint try_it`.execute(tx)
    await rename('Jumeirah')
    expect(await name()).toBe('Jumeirah')
    await sql`rollback to savepoint try_it`.execute(tx)
    expect(await name()).toBe('Deira')

    loads = 0
    await tx.selectFrom('identity.branch').select('id').forUpdate().execute()
    await name()
    await tx.selectFrom('identity.company').select('id').execute()
    await name()
    expect(loads).toBe(1)
  })
})
