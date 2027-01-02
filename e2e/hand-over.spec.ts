import { orderingApi, paymentsApi } from '@mubinflow/contracts'
import type { Page } from '@playwright/test'
import { api, expect, signUp, test, useArabic } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

const WORDS = {
  en: {
    change: 'Change',
    handed: 'Handed over',
    hand: /Hand the guest/,
    everything: 'Everything',
    why: 'Why?',
    show: 'Show what goes back',
    give: /^Give back AED/,
  },
  ar: {
    change: 'الباقي للضيف',
    handed: 'تم التسليم',
    hand: /سلّم الضيف/,
    everything: 'كل الأصناف',
    why: 'ما السبب؟',
    show: 'عرض المبلغ المعاد',
    give: /^إعادة .*\d/,
  },
} satisfies Record<'en' | 'ar', Record<string, string | RegExp>>

/** The server does what it was asked, and the till never hears of it. */
const loseTheAnswer = (page: Page, url: RegExp) =>
  page.route(url, async (route) => {
    await route.fetch()
    await route.abort()
  })

const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' })

async function bill(page: Page) {
  const company = await signUp(page)
  const { menu, tables } = await stockVenue(company)
  const branchId = company.branchId
  await api(page.request, paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 20_000 }, branchId })
  const order = await api(page.request, orderingApi.openOrder, {
    body: { channel: 'waiter', tableIds: [tables.T1 ?? ''] },
    branchId,
  })
  const full = await api(page.request, orderingApi.addLines, {
    params: { id: order.id },
    body: { lines: [{ menuItemId: menu.items.margherita ?? '', qty: 1_000 }], send: true },
    branchId,
  })
  return { branchId, check: full.checks[0]?.id ?? '', totalFils: full.checks[0]?.totals.totalFils ?? 0 }
}

for (const lang of ['en', 'ar'] as const) {
  const words = WORDS[lang]

  test(`the change is still told when the answer to the payment was lost (${lang})`, async ({ page }) => {
    const { check, totalFils } = await bill(page)
    if (lang === 'ar') await useArabic(page)
    await page.goto(`/pos/pay/${check}`)
    await loseTheAnswer(page, /\/api\/payments\/checks\/[^/]+\/pay$/)
    // A 100 note for the bill.
    await button(page, '100.00').click()
    const change = ((10_000 - totalFils) / 100).toFixed(2)
    const told = page.getByTestId('to-hand').filter({ hasText: words.change })
    await expect(told).toContainText(change)
    await page.reload()
    await expect(told).toContainText(change)
    await button(page, words.handed).click()
    await expect(told).toHaveCount(0)
    await page.reload()
    await expect(page.getByRole('heading', { level: 2 }).first()).toBeVisible()
    await expect(told).toHaveCount(0)
  })

  test(`what to hand back is still told when the answer to the refund was lost (${lang})`, async ({
    page,
  }) => {
    const { branchId, check, totalFils } = await bill(page)
    const paid = await api(page.request, paymentsApi.pay, {
      params: { id: check },
      body: { paymentId: crypto.randomUUID(), method: 'cash', amountFils: totalFils },
      branchId,
    })
    if (lang === 'ar') await useArabic(page)
    await page.goto(`/pos/refund/${paid.invoiceId}`)
    await button(page, words.everything).click()
    await page.getByLabel(words.why).fill('Wrong table')
    await button(page, words.show).click()
    await loseTheAnswer(page, /\/api\/payments\/invoices\/[^/]+\/refund$/)
    await button(page, words.give).click()
    const told = page.getByTestId('to-hand').filter({ hasText: words.hand })
    const back = (totalFils / 100).toFixed(2)
    await expect(told).toContainText(back)
    await page.reload()
    await expect(told).toContainText(back)
    await button(page, words.handed).click()
    await expect(told).toHaveCount(0)
    await page.reload()
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(told).toHaveCount(0)
  })
}
