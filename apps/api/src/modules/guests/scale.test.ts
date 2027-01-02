import { guestsApi } from '@mubinflow/contracts'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { searchText } from './domain/names.ts'

const GUESTS = 100_000
let t: TestApp
let company: TestCompany

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  // Filled straight into the tables: the point is how fast they are read.
  const first = ['Mohammed', 'Fatima', 'Ahmed', 'Sara', 'John', 'Priya', 'خالد', 'مريم']
  const last = ['Al Mansoori', 'Hassan', 'Khan', 'Smith', 'Nair', 'الفلاسي', 'Haddad', 'Saeed']
  const names = first.flatMap((f) => last.map((l) => `${f} ${l}`))
  const lines = names.map((name) => searchText({ name, regularNumber: 0, phones: [], tags: [] }))
  await t.as(company, async (ctx) => {
    await sql`
      insert into guests.guest (id, company_id, regular_number, name, source, unsubscribe_token, search)
      select overlay(overlay(md5(n::text) placing '4' from 13) placing '8' from 17)::uuid, ${ctx.companyId}, 100000 + n, (${names}::text[])[1 + n % ${names.length}], 'test', n::text,
        (${lines}::text[])[1 + n % ${names.length}] || '9715' || lpad(n::text, 8, '0') || ' '
      from generate_series(1, ${GUESTS}) n`.execute(ctx.tx)
    await sql`
      insert into guests.phone (id, company_id, guest_id, number)
      select md5('p' || n)::uuid, ${ctx.companyId}, overlay(overlay(md5(n::text) placing '4' from 13) placing '8' from 17)::uuid, '+9715' || lpad(n::text, 8, '0')
      from generate_series(1, ${GUESTS}) n`.execute(ctx.tx)
  })
  await t.app.services.pool.query('select 1')
}, 120_000)
afterAll(() => t.close())

describe('with 100,000 guests', () => {
  it.each([
    ['a regular number', '154321', 1],
    ['a whole phone number', '0500054321', 1],
    ['part of a phone number', '054321', 1],
    ['a name in the other script', 'محمد المنصوري', 8],
    ['a first name', 'Fatima', 8],
  ])('finds %s in a blink', async (_what, q, atLeast) => {
    const started = performance.now()
    const found = await company.owner.call(guestsApi.lookup, { query: { q } })
    const took = performance.now() - started
    expect(found.length).toBeGreaterThanOrEqual(atLeast)
    expect(took, `${Math.round(took)} ms`).toBeLessThan(800)
  })
})
