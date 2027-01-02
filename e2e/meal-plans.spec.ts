import { expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'

for (const lang of ['en', 'ar'] as const) {
  test(`the owner sets how short and how often a plan may pause (${lang})`, async ({ page }) => {
    if (lang === 'ar') await useArabic(page)
    await signUp(page)
    const words =
      lang === 'en'
        ? { rules: 'Pause rules', days: 'Shortest pause, in days', save: 'Save rules' }
        : { rules: 'قواعد الإيقاف المؤقت', days: 'أقصر مدة للإيقاف، بالأيام', save: 'حفظ القواعد' }
    await page.goto('/pos/subscriptions')
    await page.getByRole('button', { name: words.rules }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByLabel(words.days)).toHaveValue('7')
    await dialog.getByLabel(words.days).fill('10')
    await expectGoodPage(page)
    await dialog.getByRole('button', { name: words.save }).click()
    await expect(dialog).toBeHidden()
    await page.getByRole('button', { name: words.rules }).click()
    await expect(page.getByRole('dialog').getByLabel(words.days)).toHaveValue('10')
  })
}
