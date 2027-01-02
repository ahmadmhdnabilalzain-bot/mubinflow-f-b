import { orderingApi, paymentsApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

const WORDS = {
  en: {
    bill: 'Bill',
    unsure: 'Card payment not confirmed',
    first: 'Ask the card machine or company first',
    take: 'Take payment',
    again: 'Take more money anyway',
    yes: 'Yes, take money',
  },
  ar: {
    bill: 'الحساب',
    unsure: 'دفعة البطاقة غير مؤكدة',
    first: 'تحقّق من جهاز البطاقات أو من شركة الدفع أولاً',
    take: 'استلام الدفع',
    again: 'استلام مبلغ آخر رغم ذلك',
    yes: 'نعم، استلم المبلغ',
  },
} satisfies Record<'en' | 'ar', Record<string, string>>

for (const language of ['en', 'ar'] as const) {
  test(`the bill says a card payment is not confirmed before taking money again (${language})`, async ({
    page,
  }) => {
    const words = WORDS[language]
    const company = await signUp(page)
    const { menu, tables } = await stockVenue(company)
    const branchId = company.branchId
    await api(page.request, paymentsApi.openShift, {
      body: { drawer: 'Till 1', floatFils: 20_000 },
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
    // Half by card, and the machine's answer never comes.
    const paymentId = crypto.randomUUID()
    await api(page.request, paymentsApi.startCard, {
      params: { id: full.checks[0]?.id ?? '' },
      body: { paymentId, amountFils: 2_000 },
      branchId,
    })
    await api(page.request, paymentsApi.cardResult, {
      params: { id: paymentId },
      body: { result: 'unsure' },
      branchId,
    })

    if (language === 'ar') await useArabic(page)
    await page.goto(`/pos/order/${order.id}`)
    await page.getByRole('button', { name: words.bill, exact: true }).click()
    const dialog = page.getByRole('dialog', { name: words.bill })
    const warning = dialog.getByRole('alert')
    await expect(warning).toContainText(words.unsure)
    await expect(warning).toContainText('20.00')
    await expect(warning).toContainText(/\d{1,2}:\d{2}/)
    await expect(dialog.getByRole('link', { name: words.first })).toBeVisible()
    await expect(dialog.getByRole('link', { name: words.take, exact: true })).toHaveCount(0)
    await expectGoodPage(page)

    // Money is taken again only after a clear yes.
    await dialog.getByRole('button', { name: words.again }).click()
    await expect(page).toHaveURL(new RegExp(`/pos/order/${order.id}$`))
    await page.getByRole('button', { name: words.yes }).click()
    await expect(page).toHaveURL(/\/pos\/pay\//)
  })
}
