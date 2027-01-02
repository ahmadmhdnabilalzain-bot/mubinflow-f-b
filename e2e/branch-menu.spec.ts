import { identityApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

test('head office gives a branch room on prices and the branch uses it', async ({ page }) => {
  const company = await signUp(page)
  await stockVenue(company)
  await api(page.request, identityApi.createBranch, {
    body: { name: 'Airport', emirate: 'DXB', venueTypes: ['cafe'] },
  })
  await page.goto('/menu/branch')
  await expect(page.getByText('Head office does not let this branch change prices or dishes.')).toBeVisible()
  await page.getByLabel('Price room in percent: Marina').fill('10')
  await page.getByRole('button', { name: 'Save Marina' }).click()
  await expect(page.getByText('Prices may move 10% up or down.')).toBeVisible()
  await page.getByLabel('Price here: Latte').fill('999')
  await page.getByRole('button', { name: 'Save Latte' }).click()
  await expect(page.getByText('Head office does not allow this price here.').first()).toBeVisible()
  await expectGoodPage(page)
})

test('the branch menu in Arabic', async ({ page }) => {
  await useArabic(page)
  await signUp(page)
  await page.goto('/menu/branch')
  await expect(page.getByRole('heading', { name: 'أسعار هذا الفرع وأطباقه' })).toBeVisible()
  await expectGoodPage(page)
})
