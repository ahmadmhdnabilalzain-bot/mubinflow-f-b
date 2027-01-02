import { guestsApi, orderingApi, paymentsApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

const WORDS = {
  en: { held: 'Deposit held', left: 'Then left to pay', use: /^Take .* from the deposit$/ },
  ar: { held: 'العربون المحتجز', left: 'يبقى بعده', use: /من العربون$/ },
} satisfies Record<'en' | 'ar', Record<string, string | RegExp>>

const money = (fils: number) => (fils / 100).toFixed(2)

for (const language of ['en', 'ar'] as const) {
  test(`a deposit held for the bill is offered before any other money (${language})`, async ({ page }) => {
    const words = WORDS[language]
    const company = await signUp(page)
    const { menu, tables } = await stockVenue(company)
    const branchId = company.branchId
    await api(page.request, paymentsApi.openShift, {
      body: { drawer: 'Till 1', floatFils: 20_000 },
      branchId,
    })
    const guest = await api(page.request, guestsApi.create, {
      body: { name: 'Noor', phones: ['0507654321'] },
    })
    const order = await api(page.request, orderingApi.openOrder, {
      body: { channel: 'waiter', tableIds: [tables.T3 ?? ''] },
      branchId,
    })
    await api(page.request, orderingApi.attachGuest, {
      params: { id: order.id },
      body: { guestId: guest.id },
      branchId,
    })
    const full = await api(page.request, orderingApi.addLines, {
      params: { id: order.id },
      body: { lines: [{ menuItemId: menu.items.margherita ?? '', qty: 1_000 }], send: true },
      branchId,
    })
    await api(page.request, paymentsApi.takeDeposit, {
      body: {
        paymentId: crypto.randomUUID(),
        method: 'cash',
        amountFils: 2_000,
        detail: 'Noor, tonight',
        guestId: guest.id,
      },
      branchId,
    })
    const check = full.checks[0]?.id ?? ''
    const { openFils } = await api(page.request, paymentsApi.check, { params: { id: check }, branchId })

    if (language === 'ar') await useArabic(page)
    await page.goto(`/pos/pay/${check}`)
    const held = page.getByRole('region', { name: words.held })
    await expect(held).toContainText(money(2_000))
    await expect(held).toContainText(words.left)
    await expect(held).toContainText(money(openFils - 2_000))
    await expectGoodPage(page)
    // Enter takes the deposit, not the whole bill in cash.
    const use = held.getByRole('button', { name: words.use })
    await expect(use).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByTestId('open')).toContainText(money(openFils - 2_000))
    await expect(held).toHaveCount(0)
  })
}
