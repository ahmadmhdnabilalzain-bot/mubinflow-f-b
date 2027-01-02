import { ledgerApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'

/** A statement longer than a screen gives: the page says how much it shows, and shows the rest. */
for (const lang of ['en', 'ar'] as const) {
  test(`a long bank statement says how much of it is shown (${lang})`, async ({ page }) => {
    test.setTimeout(90_000)
    await signUp(page)
    const rows = Array.from({ length: 1_005 }, (_, i) => ({
      date: '2027-01-01',
      description: `Charge ${i}`,
      amountFils: -100,
    }))
    await api(page.request, ledgerApi.importBank, { body: { rows } })
    if (lang === 'ar') await useArabic(page)
    await page.goto('/money/bank')
    const said = page.getByRole('status').filter({ hasText: lang === 'en' ? '1,000 of 1,005 shown' : 'من' })
    await expect(said).toBeVisible()
    await said.getByRole('button', { name: lang === 'en' ? 'Show all' : 'عرض الكل' }).click()
    await expect(said).toHaveCount(0)
    await expectGoodPage(page)
  })
}
