import { catalogApi, floorApi, purchasingApi, stockApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

const PHONE = { width: 390, height: 844 }
const ML = 1_000

test('the last latte takes it off a guest’s phone, and the delivery brings it back', async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000)
  const company = await signUp(page)
  const { branchId } = company
  const { menu, tables } = await stockVenue(company)
  const milk = crypto.randomUUID()
  const supplierId = crypto.randomUUID()
  await api(page.request, stockApi.saveIngredient, {
    branchId,
    params: { id: milk },
    body: { name: 'Milk', category: 'dairy', baseUnit: 'ml', allergens: ['milk'] },
  })
  await api(page.request, stockApi.saveRecipe, {
    branchId,
    params: { kind: 'item', id: menu.items.latte },
    body: { outputQty: 1_000, lines: [{ ingredientId: milk, qty: 200 * ML }] },
  })
  await api(page.request, purchasingApi.saveSupplier, {
    branchId,
    params: { id: supplierId },
    body: { name: 'Dairy Co' },
  })
  const deliver = (ml: number) =>
    api(page.request, purchasingApi.receive, {
      branchId,
      body: {
        supplierId,
        lines: [
          {
            ingredientId: milk,
            packName: 'Pack',
            packQty: ml * ML,
            packs: 1_000,
            priceFils: 500,
            temperatureTenthC: 30,
          },
        ],
      },
    })
  await deliver(200)

  await page.goto('/sold-out')
  await page.getByRole('switch', { name: 'The menu follows the stock' }).click()
  await expect(page.getByLabel('A dish that ran out')).toBeVisible()

  const cards = await api(page.request, floorApi.qrCards, { branchId })
  const address = new URL(cards.find((c) => c.tableId === tables.T1)?.url ?? '').pathname
  const guest = await (await browser.newContext({ viewport: PHONE })).newPage()
  await guest.goto(address)
  const latte = guest.getByRole('button', { name: /^Latte/ })
  await expect(latte).toBeEnabled()
  await latte.click()
  await guest.getByRole('dialog').getByRole('button', { name: /^Add/ }).click()
  await guest.getByRole('button', { name: /^See your order/ }).click()
  await guest
    .getByRole('dialog')
    .getByRole('button', { name: /^Send to the kitchen/ })
    .click()
  await expect(guest.getByText(/Order \d+ is with the kitchen/)).toBeVisible()

  // A second guest's phone, never reloaded.
  const second = await (await browser.newContext({ viewport: PHONE })).newPage()
  await second.goto(address)
  await expect(second.getByRole('button', { name: /^Latte.*Sold out/ })).toBeVisible({ timeout: 20_000 })

  await page.getByRole('tab', { name: 'From stock' }).click()
  const row = page.getByRole('listitem', { name: 'Latte' })
  await expect(row.getByText(/Milk: 0\s(ml|L) left/)).toBeVisible({ timeout: 20_000 })
  await expectGoodPage(page)

  await deliver(1_000)
  await expect(second.getByRole('button', { name: /^Latte.*Sold out/ })).toHaveCount(0, { timeout: 20_000 })
  await expect(row).toHaveCount(0, { timeout: 20_000 })
  await expectGoodPage(second)
})

for (const lang of ['en', 'ar'] as const) {
  test(`the sold-out screen with stock following is usable on a phone in ${lang}`, async ({ page }) => {
    if (lang === 'ar') await useArabic(page)
    const company = await signUp(page)
    const { branchId } = company
    await stockVenue(company)
    await api(page.request, catalogApi.saveSettings, { branchId, body: { autoSoldOut: true } })
    await page.setViewportSize(PHONE)
    await page.goto('/sold-out')
    await expect(page.getByRole('switch').first()).toBeVisible()
    await expect(page.getByText(/catalog:|stockFollow\./)).toHaveCount(0)
    await expectGoodPage(page)
  })
}
