import { expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'

const WORDS = {
  en: {
    add: 'New contest',
    name: 'Name of the contest',
    prize: 'The prize',
    save: 'Save',
    running: 'Running',
  },
  ar: { add: 'مسابقة جديدة', name: 'اسم المسابقة', prize: 'الجائزة', save: 'حفظ', running: 'جارية' },
}

for (const lang of ['en', 'ar'] as const) {
  test(`the manager starts a contest and it shows on the staff page (${lang})`, async ({ page }) => {
    const x = WORDS[lang]
    await signUp(page)
    if (lang === 'ar') await useArabic(page)
    await page.goto('/contests')
    await page.getByRole('button', { name: x.add }).first().click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel(x.name).fill('Latte week')
    await dialog.getByLabel(x.prize, { exact: true }).fill('Dinner for two')
    await dialog.getByRole('button', { name: x.save }).click()
    const contest = page.getByRole('region', { name: 'Latte week' })
    await expect(contest).toContainText(x.running)
    await expectGoodPage(page)
    await page.goto('/my')
    await expect(page.getByRole('region', { name: 'Latte week' })).toContainText('Dinner for two')
    await expectGoodPage(page)
  })
}
