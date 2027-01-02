import { stockApi } from '@mubinflow/contracts'
import type { Page } from '@playwright/test'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { addDish } from './support/stock-dish.ts'

/** A latte made with milk, and an oat drink that could stand in for it. */
async function latte(page: Page) {
  const { companyId, branchId } = await signUp(page)
  const dish = addDish(companyId, 'Latte', 'لاتيه', 2_000)
  const make = async (name: string, nameAr: string, allergens: string[]) => {
    const id = crypto.randomUUID()
    await api(page.request, stockApi.saveIngredient, {
      branchId,
      params: { id },
      body: { name, nameAr, category: 'dairy', baseUnit: 'ml', allergens } as never,
    })
    return id
  }
  const milk = await make('Milk', 'حليب', ['milk'])
  await make('Oat drink', 'مشروب الشوفان', ['gluten'])
  await api(page.request, stockApi.saveRecipe, {
    branchId,
    params: { kind: 'item', id: dish },
    body: { outputQty: 1_000, lines: [{ ingredientId: milk, qty: 200_000 }] },
  })
}

test('milk cannot be had: the replacement shows what it adds and is taken into use', async ({ page }) => {
  await latte(page)
  await page.goto('/stock/substitutes')
  await page.getByLabel('What cannot be had?').selectOption({ label: 'Milk' })
  const oat = page.getByRole('listitem', { name: 'Oat drink' })
  await expect(oat.getByText('Latte: adds Gluten')).toBeVisible()
  await expectGoodPage(page)
  await oat.getByRole('button', { name: 'Use this instead' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Use it now' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByText(/^In use since/)).toBeVisible()
})

test('what else can I use reads in Arabic on a phone', async ({ page }) => {
  await latte(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await useArabic(page)
  await page.goto('/stock/substitutes')
  await page.getByLabel('ما الذي لا يتوفر؟').selectOption({ label: 'حليب' })
  await expect(page.getByRole('listitem', { name: 'مشروب الشوفان' })).toBeVisible()
  await expectGoodPage(page)
})
