import { insightsApi, ledgerApi } from '@mubinflow/contracts'
import { localDate } from '@mubinflow/core'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { seedSales } from './support/seed.ts'

/** What was earned tonight, taken apart on the owner's home. */
for (const lang of ['en', 'ar'] as const) {
  test(`the owner sees what tonight's profit is made of (${lang})`, async ({ page }) => {
    const who = await signUp(page)
    seedSales(who)
    const accounts = await api(page.request, ledgerApi.accounts)
    await api(page.request, ledgerApi.addExpense, {
      body: {
        date: localDate(new Date()),
        accountId: accounts.find((a) => a.key === 'rent')?.id ?? '',
        grossFils: 5_000,
        paidFrom: 'bank',
        branchId: null,
      },
    })
    await expect
      .poll(async () => (await api(page.request, insightsApi.home, { query: {} })).salesFils)
      .toBeGreaterThan(0)
    if (lang === 'ar') await useArabic(page)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/')
    const card = page.getByTestId('profit')
    const words =
      lang === 'en'
        ? ['Sales', 'Ingredients', 'Wages', 'Rent and running costs', 'Fees']
        : ['المبيعات', 'المكوّنات', 'الأجور', 'الإيجار والتكاليف الجارية', 'الرسوم']
    for (const word of words) await expect(card).toContainText(word)
    // When the day broke even stands on its own card, with the time of the sale that did it.
    const clock = page.getByTestId('clock')
    await expect(clock).toContainText(lang === 'en' ? 'The day has paid for itself.' : 'غطّى اليوم تكاليفه.')
    await expect(clock).toContainText(/\d\d:\d\d/)
    await expectGoodPage(page)
  })
}
