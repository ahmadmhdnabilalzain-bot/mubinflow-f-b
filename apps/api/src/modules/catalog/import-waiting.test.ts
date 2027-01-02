import { catalogApi, identityApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'
import { seedMenu } from '../../../test/menu-fixture.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const row = (name: string, extra: Record<string, string> = {}) => ({
  name,
  nameAr: `${name} ع`,
  section: 'From the file',
  price: '20',
  allergens: 'milk',
  calories: '300',
  ...extra,
})

describe('a spreadsheet brought into a menu that is selling', () => {
  it('keeps every dish, waiting for its allergens to be checked, and puts them on in one go', async () => {
    const company = await t.company()
    const menu = await seedMenu(t, company)
    const { brands } = await company.owner.call(identityApi.me)
    const brandId = brands[0]?.id ?? ''
    const body = { brandId, menuId: menu.menuId, rows: [row('Labneh'), row('Fatteh')] }

    const checked = await company.owner.call(catalogApi.importItems, { body: { ...body, apply: false } })
    expect(checked.rows.map((r) => [r.action, r.waiting, r.problems[0]?.code])).toEqual([
      ['create', true, 'publish_allergens_not_checked'],
      ['create', true, 'publish_allergens_not_checked'],
    ])
    expect(await company.owner.call(catalogApi.waitingDishes)).toEqual([])

    await company.owner.call(catalogApi.importItems, { body: { ...body, apply: true } })
    const waiting = await company.owner.call(catalogApi.waitingDishes)
    expect(waiting.map((w) => [w.name, w.section, w.allergens])).toEqual([
      ['Fatteh', 'From the file', ['milk']],
      ['Labneh', 'From the file', ['milk']],
    ])
    const onMenu = async () =>
      (await company.owner.call(catalogApi.getMenu, { params: { id: menu.menuId } })).sections.find(
        (s) => s.name === 'From the file',
      )?.items
    expect((await onMenu()) ?? []).toEqual([])

    const done = await company.owner.call(catalogApi.confirmDishes, {
      body: { ids: waiting.map((w) => w.id) },
    })
    expect(done).toEqual({ confirmed: 2, refused: [] })
    expect(await onMenu()).toHaveLength(2)
    expect(await company.owner.call(catalogApi.waitingDishes)).toEqual([])
  })

  it('keeps out a dish with another fault, and says which', async () => {
    const company = await t.company()
    const menu = await seedMenu(t, company)
    const { brands } = await company.owner.call(identityApi.me)
    const brandId = brands[0]?.id ?? ''
    const result = await company.owner.call(catalogApi.importItems, {
      body: { brandId, menuId: menu.menuId, apply: true, rows: [row('Manakish', { nameAr: '' })] },
    })
    expect(result.rows.map((r) => [r.action, r.problems.map((p) => p.code)])).toEqual([
      ['skip', ['publish_missing_arabic_name']],
    ])
    expect(await company.owner.call(catalogApi.waitingDishes)).toEqual([])
  })

  it('says why a waiting dish still cannot go on, and leaves it waiting', async () => {
    const company = await t.company()
    const menu = await seedMenu(t, company)
    const { brands } = await company.owner.call(identityApi.me)
    await company.owner.call(catalogApi.importItems, {
      body: { brandId: brands[0]?.id ?? '', menuId: menu.menuId, apply: true, rows: [row('Manakish')] },
    })
    const waiting = await company.owner.call(catalogApi.waitingDishes)
    const {
      id,
      status: _,
      version: __,
      placements: ___,
      ...item
    } = await company.owner.call(catalogApi.getItem, { params: { id: waiting[0]?.itemId ?? '' } })
    await company.owner.call(catalogApi.updateItem, { params: { id }, body: { ...item, nameAr: null } })
    const done = await company.owner.call(catalogApi.confirmDishes, {
      body: { ids: waiting.map((w) => w.id) },
    })
    expect(done).toEqual({
      confirmed: 0,
      refused: [{ name: 'Manakish', code: 'publish_missing_arabic_name' }],
    })
    expect(await company.owner.call(catalogApi.waitingDishes)).toHaveLength(1)
  })
})
