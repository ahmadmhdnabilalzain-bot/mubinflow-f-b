import { stockApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

for (const lang of ['en', 'ar'] as const) {
  test(`a recipe is read from the book, photographed and locked (${lang})`, async ({ page }) => {
    const company = await signUp(page)
    const { menu } = await stockVenue(company)
    const beans = newId()
    await api(page.request, stockApi.saveIngredient, {
      params: { id: beans },
      body: { name: 'Coffee beans', nameAr: 'حبوب القهوة', baseUnit: 'g', category: 'dry' },
    })
    await api(page.request, stockApi.saveRecipe, {
      params: { kind: 'item', id: menu.items.latte },
      body: { outputQty: 1_000, method: 'Pull a double shot', lines: [{ ingredientId: beans, qty: 18_000 }] },
    })
    const ar = lang === 'ar'
    if (ar) await useArabic(page)
    await page.goto('/pos/recipes')
    await page.getByRole('button', { name: ar ? 'لاتيه' : 'Latte' }).click()
    await expect(page.getByText(ar ? 'حبوب القهوة' : 'Coffee beans')).toBeVisible()
    await expect(page.getByText('Pull a double shot')).toBeVisible()
    await expect(page.getByText('AED')).toHaveCount(0)
    const picture = await page.screenshot({ clip: { x: 0, y: 0, width: 200, height: 200 } })
    await page
      .locator('input[type=file]')
      .setInputFiles({ name: 'latte.png', mimeType: 'image/png', buffer: picture })
    await expect(page.getByRole('img', { name: ar ? /^الصورة 1/ : /^Photo 1/ })).toBeVisible()
    await page.getByRole('button', { name: ar ? 'اعتماد وقفل' : 'Approve and lock' }).click()
    await expect(page.getByRole('button', { name: ar ? 'فك القفل' : 'Unlock' })).toBeVisible()
    await expect(page.locator('input[type=file]')).toHaveCount(0)
    await expectGoodPage(page)
    await page.screenshot({ path: `.data/shots/book-${lang}.png` })
  })
}
