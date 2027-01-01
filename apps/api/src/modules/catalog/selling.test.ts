import { catalogApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { json } from '../../platform/db.ts'
import { type LineRequest, resolveLines } from './index.ts'

let t: TestApp
let company: TestCompany
let menu: SeededMenu
beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  menu = await seedMenu(t, company)
})
afterAll(() => t.close())

const resolve = (...lines: LineRequest[]) =>
  t.as(company, (ctx) => resolveLines(ctx, { channel: 'waiter', lines }))
const opt = (name: string, qty = 1) => ({ optionId: menu.options[name] ?? '', qty })

describe('pricing order lines', () => {
  it('adds size and extras, and picks the default size when nobody chose', async () => {
    const [plain, large] = await resolve(
      { menuItemId: menu.items.margherita, qty: 1_000, options: [] },
      { menuItemId: menu.items.margherita, qty: 2_000, options: [opt('Large'), opt('Extra cheese', 1)] },
    )
    expect(plain).toMatchObject({ grossFils: 4_500, options: [{ name: 'Regular' }] })
    expect(large?.grossFils).toBe(2 * (4_500 + 1_500 + 700))
  })

  it('prices by weight per kilogram', async () => {
    const [line] = await resolve({ menuItemId: menu.items.steak, qty: 350_000, options: [] })
    expect(line?.grossFils).toBe(11_200)
  })

  it('updates allergens with the chosen options', async () => {
    const [oat, nutty] = await resolve(
      { menuItemId: menu.items.latte, qty: 1_000, options: [opt('Oat')] },
      { menuItemId: menu.items.margherita, qty: 1_000, options: [opt('Cashew pesto')] },
    )
    expect(oat?.allergens).toEqual(['gluten'])
    expect(nutty?.allergens).toEqual(expect.arrayContaining(['gluten', 'milk', 'tree_nuts']))
  })

  it('builds a set menu from its steps', async () => {
    const choices = [
      { stepId: menu.steps.main, menuItemId: menu.items.margherita, options: [opt('Large')] },
      { stepId: menu.steps.drink, menuItemId: menu.items.mojito, options: [] },
    ]
    const [set] = await resolve({ menuItemId: menu.items.lunch, qty: 1_000, options: [], choices })
    expect(set?.grossFils).toBe(5_900 + 1_500 + 2_000)
    expect(set?.parts.map((p) => p.item.prepArea)).toEqual(['pizza', 'bar'])
    await expect(
      resolve({ menuItemId: menu.items.lunch, qty: 1_000, options: [], choices: choices.slice(0, 1) }),
    ).rejects.toMatchObject({ code: 'combo_incomplete' })
  })

  it.each([
    [
      'too many of a group',
      () => ({ menuItemId: menu.items.margherita, qty: 1_000, options: [opt('Regular'), opt('Large')] }),
      'too_many_options',
    ],
    [
      'an option of another item',
      () => ({ menuItemId: menu.items.latte, qty: 1_000, options: [opt('Large')] }),
      'option_unknown',
    ],
    [
      'half a portion',
      () => ({ menuItemId: menu.items.latte, qty: 500, options: [] }),
      'whole_portions_only',
    ],
  ])('refuses %s', async (_name, line, code) => {
    await expect(resolve(line())).rejects.toMatchObject({ code, status: 409 })
  })

  it('lists every item with its options for other modules', async () => {
    const index = await company.owner.call(catalogApi.itemIndex)
    const pizza = index.find((i) => i.id === menu.items.margherita)
    expect(pizza).toMatchObject({ priceFils: 4_500, sectionNames: ['All'] })
    expect(pizza?.options.map((o) => o.name)).toEqual([
      'Regular',
      'Large',
      'Extra cheese',
      'Cashew pesto',
      'No onion',
    ])
  })

  it('uses a timed price only while it is on, and shows the usual one next to it', async () => {
    await t.as(company, (ctx) =>
      ctx.tx
        .insertInto('catalog.priceRule')
        .values({
          id: ctx.newId(),
          companyId: company.companyId,
          name: 'Happy hour',
          itemTypes: ['alcohol'],
          kind: 'percent_off',
          value: 5_000,
          schedule: json({ days: [], from: '17:00', to: '20:00' }),
        })
        .execute(),
    )
    const price = async () =>
      (await company.owner.call(catalogApi.sellableMenu, { query: { channel: 'waiter' } })).items.find(
        (i) => i.id === menu.items.mojito,
      )
    expect(await price()).toMatchObject({ priceFils: 5_500, usualPriceFils: null })
    t.clock.set('2027-01-01T18:00:00+04:00')
    expect(await price()).toMatchObject({ priceFils: 2_750, usualPriceFils: 5_500 })
  })

  it('refuses what is sold out in this branch, until the time it comes back', async () => {
    await t.as(company, (ctx) =>
      ctx.tx
        .insertInto('catalog.availability')
        .values({
          id: ctx.newId(),
          companyId: company.companyId,
          branchId: company.branchId,
          itemId: menu.items.latte,
          soldOut: true,
          until: '2027-01-02T06:00:00+04:00',
        })
        .execute(),
    )
    const latte = { menuItemId: menu.items.latte, qty: 1_000, options: [] }
    await expect(resolve(latte)).rejects.toMatchObject({ code: 'sold_out' })
    t.clock.set('2027-01-02T07:00:00+04:00')
    await expect(resolve(latte)).resolves.toHaveLength(1)
  })
})
