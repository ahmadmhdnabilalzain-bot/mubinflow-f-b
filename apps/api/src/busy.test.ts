import { identityApi, paymentsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../test/harness.ts'
import { howBusy } from './busy.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

describe('before a new version is put in', () => {
  it('counts the open shifts of every company on the server', async () => {
    const company = await t.company()
    await t.company()
    expect(await howBusy(t.app.services.config)).toEqual({ openShifts: 0 })
    const cashier = await t.person(company, 'cashier')
    const me = await cashier.call(identityApi.me)
    expect(me.user.id).toBeDefined()
    await cashier.call(paymentsApi.openShift, { body: { drawer: 'Front', floatFils: 0 } })
    expect(await howBusy(t.app.services.config)).toEqual({ openShifts: 1 })
  })
})
