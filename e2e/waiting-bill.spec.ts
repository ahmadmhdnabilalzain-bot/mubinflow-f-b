import { orderingApi, paymentsApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

const WORDS = {
  en: {
    bill: 'Bill',
    waiting: 'A card payment is waiting',
    settle: 'Ask the machine or stop it',
    take: 'Take payment',
  },
  ar: {
    bill: 'الحساب',
    waiting: 'دفعة بالبطاقة قيد الانتظار',
    settle: 'اسأل جهاز البطاقات أو أوقف العملية',
    take: 'استلام الدفع',
  },
} satisfies Record<'en' | 'ar', Record<string, string>>

for (const language of ['en', 'ar'] as const) {
  test(`another screen sees that a card payment waits, and where (${language})`, async ({ page }) => {
    const words = WORDS[language]
    const company = await signUp(page)
    const { menu, tables } = await stockVenue(company)
    const branchId = company.branchId
    await api(page.request, paymentsApi.openShift, {
      body: { drawer: 'Terrace till', floatFils: 20_000 },
      branchId,
    })
    const order = await api(page.request, orderingApi.openOrder, {
      body: { channel: 'waiter', tableIds: [tables.T1 ?? ''] },
      branchId,
    })
    const full = await api(page.request, orderingApi.addLines, {
      params: { id: order.id },
      body: { lines: [{ menuItemId: menu.items.margherita ?? '', qty: 1_000 }], send: true },
      branchId,
    })
    await api(page.request, paymentsApi.startCard, {
      params: { id: full.checks[0]?.id ?? '' },
      body: { paymentId: crypto.randomUUID(), amountFils: full.checks[0]?.totals.totalFils ?? 0 },
      branchId,
    })

    if (language === 'ar') await useArabic(page)
    await page.goto(`/pos/order/${order.id}`)
    await page.getByRole('button', { name: words.bill, exact: true }).click()
    const dialog = page.getByRole('dialog', { name: words.bill })
    const warning = dialog.getByRole('alert')
    await expect(warning).toContainText(words.waiting)
    await expect(warning).toContainText('Terrace till')
    await expect(warning).toContainText('45.00')
    await expect(dialog.getByRole('link', { name: words.take, exact: true })).toHaveCount(0)
    await expectGoodPage(page)
    await dialog.getByRole('link', { name: words.settle }).click()
    await expect(page).toHaveURL(/\/pos\/pay\//)
    await expect(page.locator('[data-attempt="card"]')).toBeVisible()
  })
}
