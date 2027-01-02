import { afterAll, beforeAll, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../test/harness.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

it('finds nothing in an empty list, and everything outside it', async () => {
  const company = await t.company()
  await t.as(company, async ({ tx }) => {
    const branches = tx.selectFrom('identity.branch').select('id')
    expect(await branches.where('id', 'in', []).execute()).toEqual([])
    expect(await branches.where('id', 'not in', []).execute()).toHaveLength(1)
    const companies = tx.selectFrom('identity.company').select('id')
    const nested = (ids: string[]) =>
      companies.where('id', 'in', tx.selectFrom('identity.branch').select('companyId').where('id', 'in', ids))
    expect(await nested([]).execute()).toEqual([])
    const inside = companies.where((eb) =>
      eb('id', 'in', eb.selectFrom('identity.branch').select('companyId').where('id', 'in', [])),
    )
    expect(await inside.execute()).toEqual([])
    const counted = companies.where((eb) =>
      eb(
        eb
          .selectFrom('identity.branch as b')
          .select((e) => e.fn.countAll<number>().as('n'))
          .where('b.id', 'in', []),
        '=',
        0,
      ),
    )
    expect(await counted.execute()).toHaveLength(1)
    expect(
      await companies.where((eb) => eb.or([eb('id', 'in', []), eb.not(eb('id', 'in', []))])).execute(),
    ).toHaveLength(1)
  })
})
