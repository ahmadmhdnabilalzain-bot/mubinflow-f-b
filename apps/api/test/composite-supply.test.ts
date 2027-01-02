import { orderingApi, taxApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createTestApp, type TestApp } from './harness.ts'
import { seedMenu } from './menu-fixture.ts'
import { giveTrn } from './payments-fixture.ts'

/** A set sold at one price whose parts are taxed differently: one supply, taxed as the owner has answered. */

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

it('taxes a set as it is marked until the owner says to follow its main part', async () => {
  const company = await t.company()
  await giveTrn(company)
  const menu = await seedMenu(t, company)
  // The set itself is marked zero-rated, its parts are standard-rated food and drink.
  await t.as(company, (ctx) =>
    ctx.tx.updateTable('catalog.item').set({ vatCategory: 'Z' }).where('id', '=', menu.items.lunch).execute(),
  )
  const sell = async () => {
    const order = await company.owner.call(orderingApi.openOrder, { body: { channel: 'counter' } })
    const full = await company.owner.call(orderingApi.addLines, {
      params: { id: order.id },
      body: {
        lines: [
          {
            menuItemId: menu.items.lunch,
            qty: 1_000,
            choices: [
              { stepId: menu.steps.main, menuItemId: menu.items.margherita, options: [] },
              { stepId: menu.steps.drink, menuItemId: menu.items.latte, options: [] },
            ],
          },
        ],
        send: true,
      },
    })
    return full.checks[0]?.totals.vatFils
  }

  expect((await company.owner.call(taxApi.choices)).compositeSupply).toBe('unasked')
  expect(await sell()).toBe(0)

  const choices = await company.owner.call(taxApi.choices)
  await company.owner.call(taxApi.saveChoices, { body: { ...choices, compositeSupply: 'main_part' } })
  expect(await sell()).toBeGreaterThan(0)
})
