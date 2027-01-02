import { afterAll, beforeAll, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../test/harness.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

it('sorts names the way people read them, whatever language the computer is set to', async () => {
  const { rows } = await t.app.services.pool.query<{ name: string }>(
    `select name from (values ('Owner'), ('cashier'), ('Ali'), ('زيد'), ('أحمد'), ('بدر')) as people (name) order by name`,
  )
  expect(rows.map((r) => r.name)).toEqual(['Ali', 'cashier', 'Owner', 'أحمد', 'بدر', 'زيد'])
})
