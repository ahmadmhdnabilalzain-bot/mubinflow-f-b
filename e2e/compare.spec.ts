import { expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'

test('an owner takes part in the comparison and can stop', async ({ page }) => {
  await signUp(page)
  await page.goto('/reports/compare')
  await expect(page.getByText(/at least 10 others are counted/)).toBeVisible()
  await page.getByRole('button', { name: 'Take part' }).click()
  await expect(page.getByText('Nothing to compare yet')).toBeVisible()
  await page.getByRole('button', { name: 'Stop taking part' }).click()
  await expect(page.getByRole('button', { name: 'Take part' })).toBeVisible()
})

for (const lang of ['en', 'ar'] as const) {
  test(`the comparison fits a phone and passes the checks in ${lang}`, async ({ page }) => {
    await signUp(page)
    if (lang === 'ar') await useArabic(page)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/reports/compare')
    await expect(page.getByRole('listitem').first()).toBeVisible()
    await expectGoodPage(page)
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/compare-${lang}.png` })
  })
}
