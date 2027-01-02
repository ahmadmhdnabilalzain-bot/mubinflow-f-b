import { energyApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'

const day = (back: number) => new Date(Date.now() - back * 86_400_000).toISOString().slice(0, 10)

test('a bill is read in and the meter read on the way out', async ({ page }) => {
  await signUp(page)
  await page.goto('/energy')
  await page.getByRole('button', { name: 'Add a bill' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('From').fill(day(30))
  await dialog.getByLabel('To').fill(day(1))
  await dialog.getByLabel('Units on the bill').fill('3000')
  await dialog.getByLabel('Amount without VAT').fill('1500')
  await dialog.getByRole('button', { name: 'Save' }).click()
  const card = page.getByRole('region', { name: 'Electricity' })
  await expect(card.getByText(/AED\s50\.00 a day/)).toBeVisible()
  await page.getByLabel('The meter shows').fill('1000')
  await page.getByRole('button', { name: 'I am locking up' }).click()
  await expect(page.getByLabel('The meter shows')).toHaveValue('')
  await page.getByLabel('The meter shows').fill('1000.5')
  await page.getByRole('button', { name: 'I am opening' }).click()
  await expect(page.getByText(/· 1,000\.5 · opening/)).toBeVisible()
  // Two readings a moment apart are no night, so nothing is claimed about one.
  await expect(card.getByText(/To see what runs while you are shut/)).toBeVisible()
  await card.locator('summary').click()
  await expectGoodPage(page)
})

test('energy reads in Arabic on a phone', async ({ page }) => {
  const { branchId } = await signUp(page)
  await api(page.request, energyApi.saveBill, {
    branchId,
    params: { id: crypto.randomUUID() },
    body: { utility: 'water', from: day(30), to: day(1), unitsMilli: 90_000, costFils: 90_000 },
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await useArabic(page)
  await page.goto('/energy')
  await expect(page.getByRole('region', { name: 'الماء' })).toBeVisible()
  await expectGoodPage(page)
})
