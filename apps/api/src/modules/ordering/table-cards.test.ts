import { guestOrderingApi as api, floorApi, paymentsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { seedTables } from '../../../test/floor-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'

/** A printed card promises what a phone can do: the switches decide the words, and a change names the cards. */

let t: TestApp
let company: TestCompany
let tables: Awaited<ReturnType<typeof seedTables>>

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  tables = await seedTables(t, company)
})
afterAll(() => t.close())

const choose = (defaultMode: 'look' | 'order' | 'pay' | 'pay_only') =>
  company.owner.call(api.saveSettings, {
    body: { tableCheck: 'none', defaultMode, areaModes: {}, callWaiter: true },
  })
const online = (provider: 'test' | null) =>
  company.owner.call(paymentsApi.saveGateway, { body: { provider } })
const cards = () => company.owner.call(api.tableCards)
const t1 = async () => (await cards()).cards.find((c) => c.tableId === tables.T1)
const outdated = async () => (await cards()).cards.filter((c) => c.outdated).map((c) => c.name)

describe('what a table card may say', () => {
  it('follows the guest ordering mode and whether online payment is on', async () => {
    await choose('pay')
    expect(await t1()).toMatchObject({ order: true, pay: false })
    expect((await cards()).payOff).toBe(true)
    await online('test')
    expect(await t1()).toMatchObject({ order: true, pay: true })
    expect((await cards()).payOff).toBe(false)
    await choose('order')
    expect(await t1()).toMatchObject({ order: true, pay: false })
    await choose('pay_only')
    expect(await t1()).toMatchObject({ order: false, pay: true })
    await choose('look')
    expect(await t1()).toMatchObject({ order: false, pay: false })
  })

  it('names the printed cards that a changed switch made wrong, and no others', async () => {
    await online('test')
    await choose('pay')
    expect(await outdated()).toEqual([])
    await company.owner.call(api.tableCardsPrinted, {
      body: { tableIds: [tables.T1 ?? '', tables.T2 ?? ''] },
    })
    expect(await outdated()).toEqual([])
    await online(null)
    expect(await outdated()).toEqual(['T1', 'T2'])
    await online('test')
    expect(await outdated()).toEqual([])
    await choose('order')
    expect(await outdated()).toEqual(['T1', 'T2'])
    // Printed again, they are right again.
    await company.owner.call(api.tableCardsPrinted, { body: { tableIds: [tables.T1 ?? ''] } })
    expect(await outdated()).toEqual(['T2'])
    await company.owner.call(floorApi.removeTable, { params: { id: tables.T2 ?? '' } })
    expect(await outdated()).toEqual([])
  })
})
