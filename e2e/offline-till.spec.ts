import { orderingApi, paymentsApi } from '@mubinflow/contracts'
import type { Page } from '@playwright/test'
import { api, expect, signUp, test, useArabic } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

const WORDS = {
  en: {
    exact: 'Exact amount',
    kept: 'Kept on this device. It will be sent when the connection is back',
    send: 'Send',
  },
  ar: { exact: 'المبلغ بالضبط', kept: 'محفوظ على هذا الجهاز. يُرسل عند عودة الاتصال', send: 'إرسال' },
} satisfies Record<'en' | 'ar', Record<string, string>>

async function venue(page: Page) {
  const company = await signUp(page)
  const { menu, tables } = await stockVenue(company)
  const branchId = company.branchId
  await api(page.request, paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 20_000 }, branchId })
  const order = await api(page.request, orderingApi.openOrder, {
    body: { channel: 'waiter', tableIds: [tables.T1 ?? ''] },
    branchId,
  })
  return { branchId, menu, order }
}

/** The screens still load, and nothing reaches the server: as when the venue's line is down. */
const serverGone = (page: Page, which: RegExp) => page.route(which, (route) => route.abort())

for (const language of ['en', 'ar'] as const) {
  const words = WORDS[language]

  test(`cash taken offline is said to be kept, survives a reload and arrives (${language})`, async ({
    page,
    context,
  }) => {
    const { branchId, menu, order } = await venue(page)
    const full = await api(page.request, orderingApi.addLines, {
      params: { id: order.id },
      body: { lines: [{ menuItemId: menu.items.margherita ?? '', qty: 1_000 }], send: true },
      branchId,
    })
    const check = full.checks[0]?.id ?? ''
    if (language === 'ar') await useArabic(page)
    await page.goto(`/pos/pay/${check}`)
    const exact = page.getByRole('button', { name: words.exact })
    await expect(exact).toBeVisible()
    await context.setOffline(true)
    await exact.click()
    await expect(page.getByTestId('kept')).toContainText(words.kept)
    await expect(page.getByTestId('kept')).toContainText('45.00')
    // The money is counted once: it cannot be taken again from this screen.
    await expect(exact).toHaveCount(0)

    await serverGone(page, /\/api\/payments\/checks\/[^/]+\/pay$/)
    await context.setOffline(false)
    await page.reload()
    await expect(page.getByTestId('kept')).toContainText('45.00')
    await page.unrouteAll({ behavior: 'wait' })
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    await expect(page.getByTestId('kept')).toHaveCount(0)
    const paid = await api(page.request, paymentsApi.check, { params: { id: check }, branchId })
    expect(paid.status).toBe('paid')
    expect(paid.payments).toHaveLength(1)
  })

  test(`an order sent offline is said to be kept, survives a reload and reaches the kitchen (${language})`, async ({
    page,
    context,
  }) => {
    const { branchId, order } = await venue(page)
    if (language === 'ar') await useArabic(page)
    await page.goto(`/pos/order/${order.id}`)
    await page
      .getByRole('button', { name: /^(Margherita|مارغريتا)/ })
      .first()
      .click()
    await context.setOffline(true)
    await page.getByRole('button', { name: words.send, exact: true }).click()
    await expect(page.getByTestId('kept')).toContainText(words.kept)

    await serverGone(page, /\/api\/ordering\/orders\/[^/]+\/lines$/)
    await context.setOffline(false)
    await page.reload()
    await expect(page.getByTestId('kept')).toContainText('T1')
    await page.unrouteAll({ behavior: 'wait' })
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    await expect(page.getByTestId('kept')).toHaveCount(0)
    const now = await api(page.request, orderingApi.order, { params: { id: order.id }, branchId })
    expect(now.lines.map((l) => l.state)).toEqual(['sent'])
  })
}
