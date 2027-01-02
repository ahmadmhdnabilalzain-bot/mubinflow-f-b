import { orderingApi, paymentsApi } from '@mubinflow/contracts'
import { api, expect, signUp, test } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

const WORDS = {
  en: { pay: /^Pay /, practice: 'Pay', paid: 'This bill is already paid', back: 'Go back', locale: 'en-AE' },
  ar: { pay: /^ادفع /, practice: 'ادفع', paid: 'هذه الفاتورة مدفوعة بالفعل', back: 'رجوع', locale: 'ar-AE' },
}

for (const lang of ['en', 'ar'] as const) {
  test(`a payment page left open says the bill is paid and takes nothing (${lang})`, async ({
    page,
    browser,
  }) => {
    const words = WORDS[lang]
    const company = await signUp(page)
    const { branchId } = company
    const { menu, tables } = await stockVenue(company)
    await api(page.request, paymentsApi.saveGateway, { body: { provider: 'test' } })
    const opened = await api(page.request, orderingApi.openOrder, {
      body: { channel: 'waiter', tableIds: [tables.T1], covers: 2 },
      branchId,
    })
    const order = await api(page.request, orderingApi.addLines, {
      params: { id: opened.id },
      body: { lines: [{ menuItemId: menu.items.latte, qty: 1_000 }], send: true },
      branchId,
    })
    const checkId = order.checks[0]?.id ?? ''
    const view = await api(page.request, paymentsApi.check, { params: { id: checkId }, branchId })
    const linkId = crypto.randomUUID()
    await api(page.request, paymentsApi.createPayLink, {
      params: { id: linkId },
      body: { purpose: 'check', referenceId: checkId, amountFils: view.openFils, hours: 24, language: lang },
      branchId,
    })
    const [link] = await api(page.request, paymentsApi.payLinks, {
      query: { referenceId: checkId },
      branchId,
    })

    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: words.locale })
    const guest = await context.newPage()
    await guest.goto(new URL(link?.url ?? '').pathname)
    await guest.getByRole('button', { name: words.pay }).click()
    await expect(guest.getByRole('button', { name: words.practice, exact: true })).toBeVisible()

    // Staff stop the phone payment and take the money at the till, with the page still open on the guest's phone.
    const paymentId = guest.url().split('/').pop() ?? ''
    await api(page.request, paymentsApi.cancelOnline, { params: { id: paymentId }, branchId })
    await api(page.request, paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 0 }, branchId })
    await api(page.request, paymentsApi.pay, {
      params: { id: checkId },
      body: { paymentId: crypto.randomUUID(), method: 'cash', amountFils: view.openFils, tipFils: 0 },
      branchId,
    })

    await guest.getByRole('button', { name: words.practice, exact: true }).click()
    await expect(guest.getByRole('status')).toContainText(words.paid)
    await expect(guest.getByRole('button')).toHaveCount(0)
    await expect(guest.getByRole('link', { name: words.back })).toBeVisible()
    await context.close()
  })
}
