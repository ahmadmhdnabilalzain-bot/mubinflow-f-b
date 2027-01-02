import { setupApi, stockApi, VENUE_TYPES } from '@mubinflow/contracts'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

// A store room sells nothing and has no starter menu.
it.each(VENUE_TYPES.filter((type) => type !== 'store'))(
  'the starter menu of a %s can be published as it comes, sizes and words in both languages',
  async (type) => {
    const company = await t.company({
      venueTypes: [type],
      alcoholLicensed: type !== 'cafe',
      shishaLicensed: true,
    })
    await company.owner.call(setupApi.takeSample)
    await expect(company.owner.call(setupApi.publishSample)).resolves.toBeDefined()
  },
  60_000,
)

it('shows what each starter dish costs at once, as an example until a supplier bill arrives', async () => {
  const company = await t.company({ venueTypes: ['cafe'] })
  await company.owner.call(setupApi.takeSample)
  const costs = async () => (await company.owner.call(stockApi.dishes)).filter((d) => d.hasRecipe)
  const first = await costs()
  const latte = first.find((d) => d.name === 'Flat white')
  expect(latte).toMatchObject({ example: true, incomplete: false })
  expect(latte?.costFils).toBeGreaterThan(0)
  expect(first.length).toBeGreaterThan(8)

  // The first real price of an ingredient takes the place of the typical one.
  const names = (await company.owner.call(stockApi.list)).map((i) => i.name)
  const dairy = names.find((n) => /^(fresh )?(cow |full fat )?milk$/i.test(n))
  const beans = names.find((n) => n === 'Coffee beans')
  expect([dairy, beans]).not.toContain(undefined)
  await company.owner.call(stockApi.importRows, {
    body: {
      rows: [
        { name: dairy ?? '', unit: 'l', openingQty: 10, openingPrice: 9 },
        { name: beans ?? '', unit: 'kg', openingQty: 2, openingPrice: 90 },
      ],
    },
  })
  const after = (await costs()).find((d) => d.name === 'Flat white')
  expect(after?.costFils).not.toBe(latte?.costFils)
  expect(after?.example).toBe(false)
}, 60_000)
