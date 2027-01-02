import { paymentsApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

const WORDS = {
  en: {
    report: 'Day report',
    sales: 'Cash sales',
    ahead: 'Cash for gift cards, passes, deposits and accounts',
  },
  ar: {
    report: 'تقرير اليوم',
    sales: 'المبيعات النقدية',
    ahead: 'نقد لبطاقات الهدايا والاشتراكات والعرابين والحسابات',
  },
} satisfies Record<'en' | 'ar', Record<string, string>>

for (const language of ['en', 'ar'] as const) {
  test(`a pass paid in cash is not counted as cash sales (${language})`, async ({ page }) => {
    const words = WORDS[language]
    const company = await signUp(page)
    const { menu } = await stockVenue(company)
    const branchId = company.branchId
    await api(page.request, paymentsApi.openShift, {
      body: { drawer: 'Till 1', floatFils: 20_000 },
      branchId,
    })
    await api(page.request, paymentsApi.sellValue, {
      body: {
        paymentId: crypto.randomUUID(),
        kind: 'pass',
        amountFils: 15_000,
        uses: 10,
        menuItemIds: [menu.items.latte ?? ''],
        method: 'cash',
      },
      branchId,
    })
    if (language === 'ar') await useArabic(page)
    await page.goto('/money/shifts')
    await page.getByRole('button', { name: words.report }).click()
    const row = (label: string) => page.getByText(label, { exact: true }).locator('..')
    await expect(row(words.ahead)).toContainText('150.00')
    await expect(row(words.sales)).toContainText('0.00')
    await expectGoodPage(page)
  })
}
