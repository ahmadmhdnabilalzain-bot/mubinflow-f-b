import { channelsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { registerForVat, seedApp } from '../../../test/channels-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'

const id = () => crypto.randomUUID()
const days = { from: '2027-01-01', to: '2027-01-31' }
let t: TestApp
let co: TestCompany
beforeAll(async () => {
  t = await createTestApp()
  co = await t.company()
  await registerForVat(co)
})
afterAll(() => t.close())

describe('advertising bought from delivery apps', () => {
  it('comes off what the app leaves, counts one press once and is taken back by a second entry', async () => {
    const app = await seedApp(co)
    const profit = () => co.owner.call(channelsApi.profit, { query: days })
    expect(await profit()).toEqual([])

    const entry = id()
    const body = { appId: app.id, day: '2027-01-05', amountFils: 20_000, note: 'Top of the list' }
    await co.owner.call(channelsApi.addAdSpend, { params: { id: entry }, body })
    await co.owner.call(channelsApi.addAdSpend, { params: { id: entry }, body })
    // Nothing sold: the advertising is a loss, and it shows.
    expect(await profit()).toEqual([
      expect.objectContaining({ appId: app.id, orders: 0, adsFils: 20_000, profitFils: -20_000 }),
    ])

    await co.owner.call(channelsApi.reverseAdSpend, { params: { id: entry } })
    await expect(co.owner.call(channelsApi.reverseAdSpend, { params: { id: entry } })).rejects.toMatchObject({
      code: 'already_reversed',
    })
    expect(await profit()).toEqual([])
    const entries = await co.owner.call(channelsApi.adSpend, { query: days })
    expect(entries.map((e) => [e.amountFils, e.settled]).sort()).toEqual([
      [-20_000, true],
      [20_000, true],
    ])
  })

  it('is not for a cashier', async () => {
    const cashier = await t.person(co, 'cashier', { branchId: co.branchId })
    await expect(cashier.call(channelsApi.adSpend, { query: days })).rejects.toMatchObject({
      code: 'forbidden',
    })
  })
})
