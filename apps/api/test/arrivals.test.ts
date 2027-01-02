import { afterAll, beforeAll, expect, it } from 'vitest'
import { modules } from '../src/modules.ts'
import { withSystem } from '../src/platform/db.ts'
import { createTestApp, type TestApp } from './harness.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const asked = modules
  .flatMap((m) => m.handlers ?? [])
  .flatMap((h) => (h.tables ?? []).map((table) => ({ table, handler: h.name })))

it('wakes handlers only for tables that do travel between servers', async () => {
  const travelling = await withSystem(t.app.services.db, (tx) =>
    tx.selectFrom('platform.tableRegistry').select('tableName').where('sync', '<>', 'none').execute(),
  )
  const known = new Set(travelling.map((r) => r.tableName))
  expect(asked.length).toBeGreaterThan(20)
  expect(asked.filter(({ table }) => !known.has(table))).toEqual([])
})

it('leaves handlers of other tables asleep', () => {
  const { handlersFor } = t.app.services
  expect(handlersFor('sync.rows_arrived', 'stock.ingredient').sort()).toEqual([
    'stock.ask_owner',
    'stock.settle_joined',
  ])
  expect(handlersFor('sync.rows_arrived', 'platform.audit')).toEqual([])
})
