import { catalogApi, identityApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { sellableMenu } from './index.ts'

/** What a branch may change about the company's menu. */

let t: TestApp
let company: TestCompany
let menu: SeededMenu

beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())
beforeEach(async () => {
  t.clock.set('2027-01-01T08:00:00Z')
  company = await t.company()
  menu = await seedMenu(t, company)
})

const sold = async () => {
  const { items } = await t.as(company, (ctx) => sellableMenu(ctx, { channel: 'waiter' }))
  return new Map(items.map((item) => [item.id, item.priceFils]))
}
const allow = (priceBandBp: number, mayHide = false) =>
  company.owner.call(catalogApi.saveBranchFreedom, {
    body: { branchId: company.branchId, priceBandBp, mayHide },
  })
const change = (priceFils: number | null, hidden = false) =>
  company.owner.call(catalogApi.saveBranchItem, {
    params: { id: menu.items.latte },
    body: { priceFils, hidden },
  })

describe('a branch and the company’s menu', () => {
  it('changes nothing until head office allows it, and then only as far as allowed', async () => {
    const company_price = (await sold()).get(menu.items.latte) as number
    await expect(change(company_price + 100)).rejects.toMatchObject({ code: 'outside_branch_band' })
    await expect(change(null, true)).rejects.toMatchObject({ status: 403 })

    await allow(1000)
    await change(company_price + 100)
    expect((await sold()).get(menu.items.latte)).toBe(company_price + 100)
    await expect(change(company_price * 2)).rejects.toMatchObject({ code: 'outside_branch_band' })

    // Head office takes the room back: the branch follows the company again at once.
    await allow(0)
    expect((await sold()).get(menu.items.latte)).toBe(company_price)
  })

  it('takes a dish off its own menu only where it may', async () => {
    await allow(0, true)
    await change(null, true)
    expect((await sold()).has(menu.items.latte)).toBe(false)
    const { items } = await company.owner.call(catalogApi.branchMenu)
    expect(items.find((item) => item.id === menu.items.latte)?.hidden).toBe(true)
  })

  it('leaves what a branch may change to somebody who decides for the whole company', async () => {
    const other = await company.owner.call(identityApi.createBranch, {
      body: { name: 'Second', emirate: 'AUH', venueTypes: ['cafe'] },
    })
    const manager = await t.person(company, 'manager', { branchId: other.id })
    await expect(
      manager.call(catalogApi.saveBranchFreedom, {
        body: { branchId: other.id, priceBandBp: 5000, mayHide: true },
      }),
    ).rejects.toMatchObject({ status: 403 })
  })
})
