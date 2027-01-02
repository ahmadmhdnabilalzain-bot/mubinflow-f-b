import { stockApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'

test('a fish is weighed before and after, and its true share goes into the cost', async ({ page }) => {
  await signUp(page)
  const fish = crypto.randomUUID()
  await api(page.request, stockApi.saveIngredient, {
    params: { id: fish },
    body: { name: 'Hamour, whole', nameAr: 'هامور كامل', category: 'seafood', baseUnit: 'g' },
  })

  await page.goto('/stock')
  await page.getByText('Hamour, whole').first().click()
  const panel = page.getByRole('dialog')
  await panel.getByRole('tab', { name: 'Yield test' }).click()
  await expect(panel).toContainText(/100%/)
  await panel.getByLabel('Weighed before trimming', { exact: true }).fill('4')
  await panel.getByLabel('Usable after trimming', { exact: true }).fill('1.8')
  await panel.getByRole('button', { name: 'Keep this weighing' }).click()
  await expect(panel).toContainText(/45% usable/)
  await panel.getByRole('button', { name: 'Use this in costs' }).click()
  await expect(panel).toContainText(/Recipes count 45% of it/)
  await expectGoodPage(page)

  await page.setViewportSize({ width: 390, height: 844 })
  await expectGoodPage(page)
  await useArabic(page)
  await page.goto('/stock')
  await page.getByText('هامور كامل').first().click()
  await page.getByRole('dialog').getByRole('tab', { name: 'اختبار الصافي' }).click()
  await expect(page.getByRole('dialog')).toContainText('45%')
  await expectGoodPage(page)
})
