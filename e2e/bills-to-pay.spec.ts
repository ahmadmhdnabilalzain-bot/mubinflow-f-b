import { orderingApi, paymentsApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

const HEADING = { en: 'Bills to pay', ar: 'حسابات بانتظار الدفع' }

for (const language of ['en', 'ar'] as const) {
  test(`only what is still owed stands under "Bills to pay" (${language})`, async ({ page }) => {
    const company = await signUp(page)
    const { menu, tables } = await stockVenue(company)
    const branchId = company.branchId
    await api(page.request, paymentsApi.openShift, {
      body: { drawer: 'Till 1', floatFils: 20_000 },
      branchId,
    })
    const order = async (tableId: string, qty: number) => {
      const opened = await api(page.request, orderingApi.openOrder, {
        body: { channel: 'waiter', tableIds: [tableId] },
        branchId,
      })
      if (qty === 0) return { orderId: opened.id, check: '', totalFils: 0 }
      const full = await api(page.request, orderingApi.addLines, {
        params: { id: opened.id },
        body: { lines: [{ menuItemId: menu.items.margherita ?? '', qty: qty * 1_000 }], send: true },
        branchId,
      })
      const [check] = full.checks
      return { orderId: opened.id, check: check?.id ?? '', totalFils: check?.totals.totalFils ?? 0 }
    }
    const pay = (check: string, amountFils: number) =>
      api(page.request, paymentsApi.pay, {
        params: { id: check },
        body: { paymentId: crypto.randomUUID(), method: 'cash', amountFils },
        branchId,
      })
    // Paid in full while the food is ready and not yet carried out; half paid; and a table nobody has ordered at.
    const paid = await order(tables.T1 ?? '', 1)
    const ticket = (await api(page.request, orderingApi.kitchen, { branchId })).tickets.find(
      (t) => t.orderId === paid.orderId,
    )
    for (const from of ['new', 'preparing'] as const) {
      await api(page.request, orderingApi.bumpTicket, {
        params: { id: ticket?.id ?? '' },
        body: { from },
        branchId,
      })
    }
    await pay(paid.check, paid.totalFils)
    const half = await order(tables.T2 ?? '', 2)
    await pay(half.check, 3_000)
    await order(tables.T3 ?? '', 0)

    if (language === 'ar') await useArabic(page)
    await page.goto('/pos/till')
    const bills = page.getByRole('region', { name: HEADING[language] })
    await expect(bills.getByRole('button')).toHaveCount(1)
    await expect(bills.getByRole('button')).toContainText('T2')
    await expect(bills.getByRole('button')).toContainText(((half.totalFils - 3_000) / 100).toFixed(2))
    await expectGoodPage(page)
  })
}

const CLOSE = {
  en: {
    close: 'Close shift',
    count: 'I have counted',
    unpaid: 'Bills still unpaid',
    seen: 'I have seen them',
  },
  ar: { close: 'إغلاق الوردية', count: 'انتهيت من العد', unpaid: 'حسابات لم تُدفع بعد', seen: 'اطّلعت عليها' },
} satisfies Record<'en' | 'ar', Record<string, string>>

for (const language of ['en', 'ar'] as const) {
  test(`a shift is not closed over unpaid bills without a word (${language})`, async ({ page }) => {
    const words = CLOSE[language]
    const company = await signUp(page)
    const { menu, tables } = await stockVenue(company)
    const branchId = company.branchId
    await api(page.request, paymentsApi.openShift, {
      body: { drawer: 'Till 1', floatFils: 20_000 },
      branchId,
    })
    const opened = await api(page.request, orderingApi.openOrder, {
      body: { channel: 'waiter', tableIds: [tables.T4 ?? ''] },
      branchId,
    })
    await api(page.request, orderingApi.addLines, {
      params: { id: opened.id },
      body: { lines: [{ menuItemId: menu.items.margherita ?? '', qty: 1_000 }], send: true },
      branchId,
    })
    if (language === 'ar') await useArabic(page)
    await page.goto('/pos/shift')
    await page.getByRole('button', { name: words.close }).click()
    await page.getByRole('button', { name: words.count }).click()
    const warning = page.getByRole('alert').filter({ hasText: words.unpaid })
    await expect(warning).toContainText('T4')
    await expect(warning).toContainText('45.00')
    const close = page.getByRole('button', { name: words.close })
    await expect(close).toBeDisabled()
    await expectGoodPage(page)
    await page.getByLabel(words.seen).check()
    // The drawer was counted as empty, so a reason is asked for first.
    await page.getByRole('textbox').first().fill('Counting test')
    await close.click()
    await expect.poll(async () => (await api(page.request, paymentsApi.till, { branchId })).shift).toBeNull()
  })
}
