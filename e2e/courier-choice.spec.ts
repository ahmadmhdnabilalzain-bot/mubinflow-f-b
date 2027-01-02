import { catalogApi, channelsApi, identityApi, orderingApi, paymentsApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

const WORDS = {
  en: { compare: 'Compare couriers', best: 'Book the cheapest', away: 'Does not go there', booked: 'Booked' },
  ar: { compare: 'مقارنة شركات التوصيل', best: 'احجز الأرخص', away: 'لا تصل إلى هناك', booked: 'تم الحجز' },
}

for (const lang of ['en', 'ar'] as const) {
  test(`couriers are compared and one is booked by the venue’s rule (${lang})`, async ({ page }) => {
    const x = WORDS[lang]
    const owner = await signUp(page)
    const branchId = owner.branchId
    await stockVenue(owner)
    await api(page.request, identityApi.updateCompany, {
      body: { name: 'Palm Kitchen', legalName: 'Palm Kitchen LLC', trn: '100000000000003', language: 'en' },
    })
    for (const [name, areas] of [
      ['City riders', []],
      ['Marina riders', ['Marina']],
    ] as const) {
      await api(page.request, channelsApi.saveCourier, {
        params: { id: crypto.randomUUID() },
        body: { name, provider: 'practice', auto: false, active: true, areas: [...areas] },
        branchId,
      })
    }
    await api(page.request, paymentsApi.openShift, {
      body: { drawer: 'Till 1', floatFils: 20_000 },
      branchId,
    })
    const menu = await api(page.request, catalogApi.sellableMenu, { query: { channel: 'waiter' }, branchId })
    const opened = await api(page.request, orderingApi.openOrder, {
      body: {
        channel: 'own_delivery',
        customerName: 'Mona',
        phone: '050 111 2222',
        address: 'Villa 3, Jumeirah',
      },
      branchId,
    })
    const order = await api(page.request, orderingApi.addLines, {
      params: { id: opened.id },
      body: {
        lines: [{ menuItemId: menu.items.find((i) => i.name === 'Latte')?.id ?? '', qty: 1_000 }],
        send: true,
      },
      branchId,
    })
    await api(page.request, paymentsApi.pay, {
      params: { id: order.checks[0]?.id ?? '' },
      body: {
        paymentId: crypto.randomUUID(),
        method: 'bank_transfer',
        amountFils: order.checks[0]?.openFils ?? 0,
        detail: 'Paid online',
      },
      branchId,
    })

    if (lang === 'ar') await useArabic(page)
    await page.goto('/drivers')
    const card = page.getByRole('article').filter({ hasText: 'Jumeirah' })
    await card.getByRole('button', { name: x.compare }).click()
    await expect(card.getByRole('listitem').filter({ hasText: 'Marina riders' })).toContainText(x.away)
    await expectGoodPage(page)
    await card.getByRole('button', { name: x.best }).click()
    await expect(card.getByText(/City riders ·/)).toBeVisible()
    await expectGoodPage(page)
  })
}
