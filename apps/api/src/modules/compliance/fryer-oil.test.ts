import { catalogApi, complianceApi, identityApi, orderingApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { seedTables } from '../../../test/floor-fixture.ts'
import { type Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let tables: Awaited<ReturnType<typeof seedTables>>
let cook: Client
let waiter: Client
const fryer = crypto.randomUUID()

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  menu = await seedMenu(t, company)
  tables = await seedTables(t, company)
  cook = await t.person(company, 'kitchen', { name: 'Ravi' })
  waiter = await t.person(company, 'waiter')
  // Here the margherita comes out of the fryer.
  const { id: _, ...item } = await company.owner.call(catalogApi.getItem, {
    params: { id: menu.items.margherita },
  })
  await company.owner.call(catalogApi.updateItem, {
    params: { id: menu.items.margherita },
    body: { ...item, prepArea: 'fryer' } as never,
  })
  await company.owner.call(complianceApi.saveEquipment, {
    params: { id: fryer },
    body: { kind: 'fryer', name: 'Fryer 1' },
  })
})
afterAll(() => t.close())

const oil = async () => (await cook.call(complianceApi.fryers))[0]
async function sell(qty: number) {
  const order = await waiter.call(orderingApi.openOrder, {
    body: { channel: 'waiter', tableIds: [tables.T1] },
  })
  await waiter.call(orderingApi.addLines, {
    params: { id: order.id },
    body: {
      send: true,
      holdCourses: [],
      lines: [
        {
          menuItemId: menu.items.margherita,
          qty: qty * 1_000,
          options: [{ optionId: menu.options.Regular ?? '', qty: 1 }],
        },
        {
          menuItemId: menu.items.latte,
          qty: 1_000,
          options: [{ optionId: menu.options['Full fat'] ?? '', qty: 1 }],
        },
      ],
    },
  })
  await t.drainEvents()
}
const due = async () =>
  (await company.owner.call(identityApi.listNotifications, { query: {} })).items.filter(
    (n) => n.kind === 'compliance.oil_due',
  )

describe('frying oil by use', () => {
  it('counts only the fried dishes sold since the oil was changed, and says once when a change is due', async () => {
    await sell(3)
    expect(await oil()).toMatchObject({ name: 'Fryer 1', baskets: null, due: false })

    await company.owner.call(complianceApi.saveFryerRule, {
      params: { id: fryer },
      body: { changeAfterBaskets: 5, portionsPerBasket: 2 },
    })
    t.clock.advance({ hours: 1 })
    await cook.call(complianceApi.oilChanged, { params: { id: fryer } })
    expect(await oil()).toMatchObject({ baskets: 0, changedBy: 'Ravi', due: false })

    t.clock.advance({ minutes: 1 })
    await sell(8)
    expect(await oil()).toMatchObject({ baskets: 4, due: false })
    expect(await due()).toEqual([])
    await sell(2)
    await sell(2)
    expect(await oil()).toMatchObject({ baskets: 6, due: true })
    expect(await due()).toHaveLength(1)

    // A new filling starts again.
    t.clock.advance({ minutes: 30 })
    await cook.call(complianceApi.oilChanged, { params: { id: fryer } })
    expect(await oil()).toMatchObject({ baskets: 0, due: false })
  })

  it('takes two taps as one change, and keeps the limit for a manager', async () => {
    t.clock.advance({ hours: 1 })
    await cook.call(complianceApi.oilChanged, { params: { id: fryer } })
    await expect(cook.call(complianceApi.oilChanged, { params: { id: fryer } })).rejects.toMatchObject({
      code: 'oil_just_changed',
    })
    await expect(
      cook.call(complianceApi.saveFryerRule, {
        params: { id: fryer },
        body: { changeAfterBaskets: 1, portionsPerBasket: 1 },
      }),
    ).rejects.toMatchObject({ status: 403 })
  })

  it('shows the last written check, and nothing to another company', async () => {
    await cook.call(complianceApi.record, { body: { kind: 'frying_oil', equipmentId: fryer, passed: true } })
    expect(await oil()).toMatchObject({ checkPassed: true })
    const other = await t.company()
    expect(await other.owner.call(complianceApi.fryers)).toEqual([])
    await expect(other.owner.call(complianceApi.oilChanged, { params: { id: fryer } })).rejects.toMatchObject(
      { status: 404 },
    )
  })
})
