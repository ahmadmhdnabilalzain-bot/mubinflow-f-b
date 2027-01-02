import { guestOrderingApi, paymentsApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

const WORDS = {
  en: {
    locale: 'en-AE',
    you: 'Your name',
    phone: 'Your mobile number',
    pays: 'Who pays',
    start: 'Start the round',
    add: 'One more: Margherita',
    send: 'Add my choice',
    mine: 'Waiting for the host to pay',
    payAll: 'Pay for everybody',
    practice: 'Pay',
    paid: 'Paid. Your order will be ready at',
  },
  ar: {
    locale: 'ar-AE',
    you: 'اسمك',
    phone: 'رقم هاتفك المحمول',
    pays: 'من يدفع',
    start: 'ابدأ الطلب',
    add: 'زيادة واحد: مارغريتا',
    send: 'أضف اختياري',
    mine: 'بانتظار دفع المنظِّم',
    payAll: 'ادفع عن الجميع',
    practice: 'ادفع',
    paid: 'تم الدفع. طلبكم سيكون جاهزاً الساعة',
  },
}

for (const lang of ['en', 'ar'] as const) {
  test(`an office round: a colleague chooses and the host pays for all (${lang})`, async ({
    page,
    browser,
  }) => {
    const words = WORDS[lang]
    const company = await signUp(page)
    const { branchId } = company
    await stockVenue(company)
    await api(page.request, paymentsApi.saveGateway, { body: { provider: 'test' } })
    const shop = await api(page.request, guestOrderingApi.getShop, { branchId })
    const { url: _url, paused: _paused, busy: _busy, ...settings } = shop
    await api(page.request, guestOrderingApi.saveShop, {
      body: { ...settings, enabled: true, pickup: true, rounds: true },
      branchId,
    })

    const phone = { viewport: { width: 390, height: 844 }, locale: words.locale }
    const host = await (await browser.newContext(phone)).newPage()
    await host.goto(`/round/${branchId}`)
    await host.getByLabel(words.you).fill('Ali')
    await host.getByLabel(words.phone).fill('0501234567')
    await host.getByLabel(words.pays).selectOption('host')
    await expectGoodPage(host)
    await host.getByRole('button', { name: words.start }).click()
    const link = host.getByRole('link', { name: /join=/ })
    await expect(link).toBeVisible()

    const colleague = await (await browser.newContext(phone)).newPage()
    await colleague.goto((await link.getAttribute('href')) ?? '')
    await colleague.getByLabel(words.you).fill('Sara')
    await colleague.getByRole('button', { name: words.add }).click()
    await expectGoodPage(colleague)
    await colleague.getByRole('button', { name: words.send }).click()
    await expect(colleague.getByText(words.mine)).toBeVisible()
    await expectGoodPage(colleague)

    // The host's page hears of it by itself.
    await expect(host.getByText('Sara')).toBeVisible({ timeout: 15_000 })
    await expectGoodPage(host)
    await host.getByRole('button', { name: words.payAll }).click()
    await host.getByRole('button', { name: words.practice, exact: true }).click()
    await expect(host.getByRole('status')).toContainText(words.paid)
    await expectGoodPage(host)
  })
}
