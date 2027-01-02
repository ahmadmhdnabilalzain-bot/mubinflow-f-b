import { paymentsApi, treatsApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

const WORDS = {
  en: {
    locale: 'en-AE',
    add: 'One more: Latte',
    friend: "Your friend's name",
    you: 'Your name',
    pay: /^Pay /,
    practice: 'Pay',
    until: 'Can be used until',
    from: 'Ali is treating you',
    code: 'Show this code to the staff before you pay',
    refuse: 'No thank you',
    refused: 'Declined: the money went back to who paid',
  },
  ar: {
    locale: 'ar-AE',
    add: 'زيادة واحد: لاتيه',
    friend: 'اسم صديقك',
    you: 'اسمك',
    pay: /^ادفع /,
    practice: 'ادفع',
    until: 'صالحة حتى',
    from: 'Ali يضيّفك',
    code: 'أرِ هذا الرمز للموظفين قبل الدفع',
    refuse: 'لا، شكراً',
    refused: 'تم الاعتذار: عاد المبلغ إلى من دفعه',
  },
}

for (const lang of ['en', 'ar'] as const) {
  test(`a guest treats a friend, who opens the link and declines (${lang})`, async ({ page, browser }) => {
    const words = WORDS[lang]
    const company = await signUp(page)
    await stockVenue(company)
    await api(page.request, paymentsApi.saveGateway, { body: { provider: 'test' } })
    await api(page.request, treatsApi.save, { body: { online: true, days: 30 }, branchId: company.branchId })

    const phone = { viewport: { width: 390, height: 844 }, locale: words.locale }
    const buyer = await (await browser.newContext(phone)).newPage()
    await buyer.goto(`/treat/${company.branchId}`)
    await buyer.getByRole('button', { name: words.add }).click()
    await buyer.getByLabel(words.friend).fill('Sara')
    await buyer.getByLabel(words.you).fill('Ali')
    // The last day is told before any money moves.
    await expect(buyer.getByText(words.until)).toBeVisible()
    await expectGoodPage(buyer)
    await buyer.getByRole('button', { name: words.pay }).click()
    await buyer.getByRole('button', { name: words.practice, exact: true }).click()
    const link = buyer.getByRole('link', { name: /gift=/ })
    await expect(link).toBeVisible()
    await expectGoodPage(buyer)

    const friend = await (await browser.newContext(phone)).newPage()
    await friend.goto((await link.getAttribute('href')) ?? '')
    await expect(friend.getByRole('heading', { name: words.from })).toBeVisible()
    await expect(friend.getByText(words.code)).toBeVisible()
    await expectGoodPage(friend)
    await friend.getByRole('button', { name: words.refuse }).click()
    await friend.getByRole('button', { name: words.refuse }).click()
    await expect(friend.getByRole('status')).toHaveText(words.refused)
  })
}
