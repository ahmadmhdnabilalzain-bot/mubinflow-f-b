import { catalogApi, orderingApi, stockApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from './harness.ts'
import { seedMenu } from './menu-fixture.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

describe('what a recipe holds marks the dish', () => {
  it('with no tick on the item: allergens, pork and alcohol reach the menu, the law and the kitchen', async () => {
    const company = await t.company({ venueTypes: ['restaurant'] })
    const menu = await seedMenu(t, company)
    const owner = company.owner
    const ingredient = async (body: object) =>
      (await owner.call(stockApi.saveIngredient, { params: { id: newId() }, body: body as never })).id
    const wine = await ingredient({ name: 'Cooking wine', category: 'alcohol', baseUnit: 'ml' })
    const bacon = await ingredient({
      name: 'Bacon',
      category: 'meat',
      baseUnit: 'g',
      containsPork: true,
      allergens: ['sulphites'],
    })
    const dish = menu.items.latte ?? ''
    const add = async () => {
      const order = await owner.call(orderingApi.openOrder, { body: { channel: 'counter' } })
      return owner.call(orderingApi.addLines, {
        params: { id: order.id },
        body: { lines: [{ menuItemId: dish, qty: 1_000, options: [] }], send: true },
      })
    }
    const onMenu = async () =>
      (await owner.call(catalogApi.sellableMenu, { query: { channel: 'counter' } })).items.find(
        (i) => i.id === dish,
      )

    expect(await onMenu()).toMatchObject({ containsPork: false, containsAlcohol: false })
    await owner.call(stockApi.saveRecipe, {
      params: { kind: 'item', id: dish },
      body: {
        outputQty: 1_000,
        lines: [
          { ingredientId: wine, qty: 20_000 },
          { ingredientId: bacon, qty: 30_000 },
        ],
      } as never,
    })
    expect(await onMenu()).toMatchObject({ containsPork: true, containsAlcohol: true })
    expect((await onMenu())?.allergens).toContain('sulphites')
    // Pork needs Dubai's permit and alcohol a licence, whatever the item was ticked as.
    await expect(add()).rejects.toMatchObject({ code: expect.stringMatching(/^(pork_|serve_)/) })
  })

  it('says on the kitchen ticket that the dish holds alcohol', async () => {
    const company = await t.company({ venueTypes: ['restaurant'], alcoholLicensed: true })
    const menu = await seedMenu(t, company)
    const owner = company.owner
    const { id: wine } = await owner.call(stockApi.saveIngredient, {
      params: { id: newId() },
      body: { name: 'Cooking wine', category: 'alcohol', baseUnit: 'ml' },
    })
    const dish = menu.items.latte ?? ''
    await owner.call(stockApi.saveRecipe, {
      params: { kind: 'item', id: dish },
      body: { outputQty: 1_000, lines: [{ ingredientId: wine, qty: 20_000 }] },
    })
    const { id } = await owner.call(orderingApi.openOrder, { body: { channel: 'counter' } })
    await owner.call(orderingApi.idCheck, {
      params: { id },
      body: { kind: 'alcohol', outcome: 'passed', document: 'passport' },
    })
    await owner.call(orderingApi.addLines, {
      params: { id },
      body: { lines: [{ menuItemId: dish, qty: 1_000, options: [] }], send: true },
    })
    const board = await owner.call(orderingApi.kitchen, { query: {} })
    expect(board.tickets.flatMap((ticket) => ticket.lines).map((l) => l.holds)).toEqual([['alcohol']])
  })
})
