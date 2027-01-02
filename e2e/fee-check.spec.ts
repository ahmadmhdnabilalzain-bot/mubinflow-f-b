import { expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'

test('the owner writes down an agreed fee and sees that nothing is claimed yet', async ({ page }) => {
  await signUp(page)
  await page.goto('/money/fee-check')
  await expect(page.getByText('No fee is written down yet')).toBeVisible()
  await page.getByLabel('Fee in percent, without VAT').fill('2.5')
  await page.getByLabel('Days until it reaches the bank').fill('3')
  await page.getByRole('button', { name: 'Add fee' }).click()
  await expect(page.getByText('2.5% + AED 0.00, in the bank within 3 days')).toBeVisible()
  await expect(page.getByText('No payout kept more than agreed.')).toBeVisible()
  await expect(page.getByText('Nothing is late')).toBeVisible()
  await expectGoodPage(page)
})

test('fees and missing money in Arabic', async ({ page }) => {
  await useArabic(page)
  await signUp(page)
  await page.goto('/money/fee-check')
  await expect(page.getByRole('heading', { name: 'الرسوم والمبالغ الناقصة' })).toBeVisible()
  await expectGoodPage(page)
})
