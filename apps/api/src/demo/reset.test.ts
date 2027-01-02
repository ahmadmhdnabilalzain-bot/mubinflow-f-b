import { identityApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../test/harness.ts'
import { allCompanyIds, markAsDemo } from '../modules/identity/index.ts'
import { refusal } from './reset.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

it('lets a demo installation be rebuilt only when nothing real is in it', async () => {
  const company = await t.company()
  const url = t.app.services.config.adminDatabaseUrl as string
  expect(await refusal(undefined, url)).toContain('MF_DEMO')
  expect(await refusal('1', url)).toContain('not demos')
  expect((await company.owner.call(identityApi.me)).company.demo).toBe(false)
  await markAsDemo(t.app.services.db, await allCompanyIds(t.app.services.db))
  expect(await refusal('1', url)).toBeNull()
  expect((await company.owner.call(identityApi.me)).company.demo).toBe(true)
})
