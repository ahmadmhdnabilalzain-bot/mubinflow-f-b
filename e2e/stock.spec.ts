import { stockApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { addDish } from './support/stock-dish.ts'

const sheet = 'name,unit,quantity,price,reorder level\nChicken,kg,6,18,5\nBread roll,pc,100,1,\n'

test('an owner imports stock, costs a dish, records waste and counts', async ({ page }) => {
  test.setTimeout(90_000)
  const { companyId, branchId } = await signUp(page)
  addDish(companyId, 'Chicken sandwich', 'ساندويتش دجاج', 2_625)

  await page.goto('/stock')
  await expect(page.getByText('No ingredients yet')).toBeVisible()
  await page.getByRole('button', { name: 'Import from Excel' }).click()
  await page
    .getByLabel('Excel or CSV file')
    .setInputFiles({ name: 'stock.csv', mimeType: 'text/csv', buffer: Buffer.from(sheet) })
  await page.getByRole('button', { name: 'Import 2 rows' }).click()
  await expect(page.getByRole('row', { name: /Chicken.*6 kg/ })).toBeVisible()

  await page.getByRole('link', { name: 'Recipes and dish costs' }).click()
  await page.getByRole('button', { name: /Chicken sandwich/ }).click()
  const panel = page.getByRole('dialog')
  await panel.getByRole('button', { name: 'Add ingredient' }).click()
  await panel.getByLabel('Ingredient', { exact: true }).selectOption({ label: 'Chicken' })
  await panel.getByLabel('Quantity', { exact: true }).fill('200')
  await panel.getByRole('button', { name: 'Save recipe' }).click()
  await expect(panel.getByText('Cost of one portion: AED 3.60')).toBeVisible()
  await panel.getByRole('button', { name: 'Close' }).click()
  await expect(page.getByRole('row', { name: /Chicken sandwich.*3\.60.*14\.4%/ })).toBeVisible()

  await page.getByRole('link', { name: 'Waste and preparation' }).click()
  await page.getByRole('button', { name: 'Record waste' }).click()
  await panel.getByLabel('What', { exact: true }).selectOption({ label: 'Chicken' })
  await panel.getByLabel('How much', { exact: true }).fill('2')
  await panel.getByLabel('Reason').selectOption('expired')
  await panel.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('row', { name: /Chicken.*Expired/ })).toBeVisible()

  await page.getByRole('link', { name: 'Stock', exact: true }).click()
  await expect(page.getByRole('row', { name: /Chicken.*Running low.*4 kg/ })).toBeVisible()

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/stock/count')
  await page.getByRole('button', { name: 'Count everything' }).click()
  await page.getByLabel('Chicken', { exact: true }).fill('3.5')
  await page.getByLabel('Chicken', { exact: true }).press('Enter')
  await expect(page.getByText('1 of 2 counted')).toBeVisible()
  await expectGoodPage(page)
  await page.reload()
  await expect(page.getByLabel('Chicken', { exact: true })).toHaveValue('3.5')
  await page.getByLabel('Bread roll', { exact: true }).fill('100')
  await page.getByLabel('Bread roll', { exact: true }).press('Enter')
  await expect(page.getByText('2 of 2 counted')).toBeVisible()
  await page.getByRole('button', { name: 'Finish and send for approval' }).click()
  await page.setViewportSize({ width: 1366, height: 768 })
  await page.getByRole('row', { name: /Waiting for approval/ }).click()
  await expect(page.getByRole('row', { name: /Chicken.*3\.5 kg/ })).toBeVisible()
  await page.getByRole('button', { name: 'Approve count' }).click()
  await expect(page.getByText('Approved', { exact: true })).toBeVisible()
  const stock = await api(page.request, stockApi.list, { branchId })
  expect(stock.find((s) => s.name === 'Chicken')?.onHandQty).toBe(3_500_000)
})

for (const lang of ['en', 'ar'] as const) {
  test(`stock pages are usable on a desk and a phone in ${lang}`, async ({ page }) => {
    test.setTimeout(120_000)
    if (lang === 'ar') await useArabic(page)
    const { companyId, branchId } = await signUp(page)
    const dish = addDish(companyId, 'Chicken sandwich', 'ساندويتش دجاج', 2_625)
    await api(page.request, stockApi.importRows, {
      branchId,
      body: {
        rows: [
          { name: 'Chicken', nameAr: 'دجاج', unit: 'kg', openingQty: 4, openingPrice: 18, reorderLevel: 5 },
        ],
      },
    })
    const [chicken] = await api(page.request, stockApi.list, { branchId })
    await api(page.request, stockApi.saveRecipe, {
      branchId,
      params: { kind: 'item', id: dish },
      body: { outputQty: 1_000, lines: [{ ingredientId: chicken?.id ?? '', qty: 200_000 }] },
    })
    await api(page.request, stockApi.recordUsage, {
      branchId,
      body: { kind: 'waste', ingredientId: chicken?.id, qty: 100_000, reason: 'spoiled' },
    })
    const paths = [
      '/stock',
      `/stock?item=${chicken?.id}`,
      '/stock/recipes',
      `/stock/recipes?dish=${dish}`,
      '/stock/count',
      '/stock/log',
      '/stock/transfers',
      '/stock/usage',
      '/stock/menu-engineering',
    ]
    for (const size of [
      { width: 1366, height: 768 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(size)
      for (const path of paths) {
        await page.goto(path)
        await expect(page.locator('h1').first()).toBeVisible()
        await expect(page.getByText(lang === 'ar' ? 'جارٍ التحميل' : 'Loading')).toHaveCount(0)
        await expectGoodPage(page)
      }
    }
  })
}
