import { catalogApi, purchasingApi, stockApi } from '@mubinflow/contracts'
import type { Page } from '@playwright/test'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { addDish } from './support/stock-dish.ts'

/** A sandwich at AED 20 whose chicken, AED 18 a kilogram until now, is billed at AED 36 today. */
async function dearerChicken(page: Page) {
  const { companyId, branchId } = await signUp(page)
  const dish = addDish(companyId, 'Chicken sandwich', 'ساندويتش دجاج', 2_000)
  const chickenId = crypto.randomUUID()
  await api(page.request, stockApi.saveIngredient, {
    branchId,
    params: { id: chickenId },
    body: { name: 'Chicken', nameAr: 'دجاج', category: 'poultry', baseUnit: 'g' },
  })
  await api(page.request, stockApi.saveRecipe, {
    branchId,
    params: { kind: 'item', id: dish },
    body: { outputQty: 1_000, lines: [{ ingredientId: chickenId, qty: 200_000 }] },
  })
  const supplierId = crypto.randomUUID()
  await api(page.request, purchasingApi.saveSupplier, {
    branchId,
    params: { id: supplierId },
    body: { name: 'Poultry Co' },
  })
  const day = (back: number) => new Date(Date.now() - back * 86_400_000).toISOString().slice(0, 10)
  for (const [number, date, netFils] of [
    ['P1', day(60), 1_800],
    ['P2', day(0), 3_600],
  ] as const) {
    await api(page.request, purchasingApi.postBill, {
      branchId,
      body: {
        supplierId,
        number,
        date,
        receiveNow: true,
        lines: [
          {
            account: 'stock',
            description: 'Chicken',
            ingredientId: chickenId,
            qty: 1_000_000,
            netFils,
            vatFils: 0,
          },
        ],
      },
    })
  }
  return { branchId, dish }
}

test('a dearer bill shows the dish it hurts, and one press puts the price right', async ({ page }) => {
  const { branchId, dish } = await dearerChicken(page)
  await page.goto('/stock/price-shock')
  const card = page.getByRole('region', { name: 'Chicken sandwich' })
  // 200 g at AED 36 is AED 7.20, 37.8% of what AED 20 brings in without VAT.
  await expect(card.getByText(/Costs AED\s7\.20 to make/)).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText(/Chicken: AED\s18\.00 per kg → AED\s36\.00 per kg/)).toBeVisible()
  await expectGoodPage(page)
  await card.getByRole('button', { name: /Change price to AED\s25\.25/ }).click()
  await expect(page.getByText('No dish is hurt by a new price')).toBeVisible()
  const item = await api(page.request, catalogApi.getItem, { branchId, params: { id: dish } })
  expect(item.priceFils).toBe(2_525)
})

test('the price shock page reads in Arabic on a phone', async ({ page }) => {
  await dearerChicken(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await useArabic(page)
  await page.goto('/stock/price-shock')
  await expect(page.getByRole('region', { name: 'ساندويتش دجاج' })).toBeVisible({ timeout: 15_000 })
  await expectGoodPage(page)
})
