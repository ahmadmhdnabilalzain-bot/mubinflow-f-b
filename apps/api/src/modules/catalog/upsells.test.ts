import { catalogApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'

/** What the till suggests after a dish. Nothing is suggested until the owner says so. */

let t: TestApp
let company: TestCompany
let menu: SeededMenu
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())
beforeEach(async () => {
  company = await t.company()
  menu = await seedMenu(t, company)
})

const suggested = async (itemId: string) => {
  const live = await company.owner.call(catalogApi.sellableMenu, { query: { channel: 'counter' } })
  return live.items.find((i) => i.id === itemId)?.upsellIds
}
const save = (targetId: string, kind: 'item' | 'section', itemIds: string[]) =>
  company.owner.call(catalogApi.saveUpsell, { params: { id: targetId }, body: { kind, itemIds } })

describe('upsell prompts', () => {
  it('are off until set, and set per category or per dish, the dish first', async () => {
    const { latte, margherita, mojito, steak } = menu.items
    expect(await suggested(latte)).toEqual([])

    await save(menu.sectionId, 'section', [margherita, latte])
    // A dish never suggests itself.
    expect(await suggested(latte)).toEqual([margherita])
    expect(await suggested(mojito)).toEqual([margherita, latte])

    await save(latte, 'item', [steak])
    expect(await suggested(latte)).toEqual([steak])
    expect(await suggested(mojito)).toEqual([margherita, latte])

    expect(await company.owner.call(catalogApi.upsells, {})).toMatchObject([
      { targetKind: 'section', itemIds: [margherita, latte] },
      { targetKind: 'item', targetName: 'Latte', itemIds: [steak] },
    ])

    // Nothing chosen takes the rule away: the category speaks again.
    await save(latte, 'item', [])
    expect(await suggested(latte)).toEqual([margherita])
    expect(await company.owner.call(catalogApi.upsells, {})).toHaveLength(1)
  })

  it('are for whoever manages the menu, and only with dishes of this company', async () => {
    const cashier = await t.person(company, 'cashier')
    await expect(
      cashier.call(catalogApi.saveUpsell, {
        params: { id: menu.items.latte },
        body: { kind: 'item', itemIds: [menu.items.steak] },
      }),
    ).rejects.toMatchObject({ code: 'forbidden' })
    const other = await t.company()
    const theirs = await seedMenu(t, other)
    await expect(save(menu.items.latte, 'item', [theirs.items.latte])).rejects.toMatchObject({
      code: 'not_found',
    })
    await expect(save(theirs.items.latte, 'item', [menu.items.latte])).rejects.toMatchObject({
      code: 'not_found',
    })
  })
})
