import { insightsApi, paymentsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'

/** "Something is wrong" (E74): facts for those with the right, with the person's side beside them. */

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
  t.clock.set('2027-01-01T12:00:00Z')
})
afterAll(() => t.close())

describe('worth a look', () => {
  it('shows a drawer opened without a sale, takes the person’s side, and is for those with the right', async () => {
    const company = await t.company()
    const owner = company.owner
    await owner.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 20_000 } })
    await owner.call(paymentsApi.drawer, {
      body: { kind: 'no_sale', amountFils: 0, reason: 'Change for a guest' },
    })
    await t.drainEvents()
    const [fact] = await owner.call(insightsApi.exceptions, { query: {} })
    expect(fact).toMatchObject({ kind: 'drawer_no_sale', reason: 'Change for a guest', sides: [] })
    const side = (ref: string) =>
      owner.call(insightsApi.addSide, {
        body: { about: 'drawer_no_sale', ref, said: 'A guest asked for coins.' },
      })
    await side(fact?.ref as string)
    await expect(side('nothing')).rejects.toMatchObject({ status: 404 })
    expect((await owner.call(insightsApi.exceptions, { query: {} }))[0]?.sides).toMatchObject([
      { said: 'A guest asked for coins.' },
    ])
    const waiter = await t.person(company, 'waiter')
    await expect(waiter.call(insightsApi.exceptions, { query: {} })).rejects.toMatchObject({ status: 403 })
  })
})
