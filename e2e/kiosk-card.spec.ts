import { devicesApi, guestOrderingApi, identityApi, paymentsApi } from '@mubinflow/contracts'
import type { Page } from '@playwright/test'
import { api, expect, expectGoodPage, signUp, test } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

const WORDS = {
  en: {
    locale: 'en-AE',
    latte: /^Latte/,
    add: /^Add/,
    basket: /your order/i,
    order: /^Order ·/,
    card: 'Pay by card here',
    follow: 'Follow the card machine',
    paid: 'Paid. Thank you.',
  },
  ar: {
    locale: 'ar-AE',
    latte: /^لاتيه/,
    add: /^أضف/,
    basket: /طلبك/,
    order: /^اطلب ·/,
    card: 'ادفع بالبطاقة هنا',
    follow: 'اتبع تعليمات جهاز البطاقات',
    paid: 'تم الدفع. شكراً لك.',
  },
}

/** A paired device: what it is and what it signs its requests with. */
async function paired(page: Page, branchId: string, name: string, kind: 'waiter' | 'bridge') {
  const { pairingCode, device } = await api(page.request, identityApi.createDevice, {
    body: { name, kind },
    branchId,
  })
  return { id: device.id, pairingCode }
}

for (const lang of ['en', 'ar'] as const) {
  test(`a guest pays by card at the kiosk's own machine (${lang})`, async ({ page, browser }) => {
    const words = WORDS[lang]
    const company = await signUp(page)
    const { branchId } = company
    await stockVenue(company)
    await api(page.request, paymentsApi.saveGateway, { body: { provider: 'test' } })
    await api(page.request, guestOrderingApi.saveSettings, { body: { kioskPayFirst: true }, branchId })
    const tabletDevice = await paired(page, branchId, 'Lobby tablet', 'waiter')
    await api(page.request, devicesApi.addPeripheral, {
      body: {
        kind: 'terminal',
        name: 'At the tablet',
        connection: 'test',
        provider: 'test',
        routes: [],
        tillId: tabletDevice.id,
      },
      branchId,
    })
    const pc = await paired(page, branchId, 'PC', 'bridge')
    const { deviceToken } = await api(page.request, identityApi.pairDevice, {
      body: { code: pc.pairingCode },
    })
    const bridge = { 'x-device-token': deviceToken }

    const tablet = await (
      await browser.newContext({ viewport: { width: 800, height: 1280 }, locale: words.locale })
    ).newPage()
    await tablet.goto('/device')
    await tablet.locator('input').fill(tabletDevice.pairingCode)
    await tablet.locator('button[type="submit"]').click()
    await expect(tablet.locator('input')).toHaveCount(0)
    await tablet.goto('/kiosk')
    await tablet.getByRole('button', { name: words.latte }).click()
    await tablet.getByRole('dialog').getByRole('button', { name: words.add }).click()
    await tablet.getByRole('button', { name: words.basket }).click()
    await tablet.getByRole('dialog').getByRole('button', { name: words.order }).click()
    await tablet.getByRole('button', { name: words.card }).click()
    await expect(tablet.getByText(words.follow, { exact: false })).toBeVisible()
    await expectGoodPage(tablet)

    // The bridge beside the tablet drives the machine and says it approved.
    const { jobs } = await api(page.request, devicesApi.bridgeJobs, { headers: bridge })
    await api(page.request, devicesApi.bridgeResult, {
      params: { id: jobs[0]?.id ?? '' },
      body: { result: 'approved' },
      headers: bridge,
    })
    await expect(tablet.getByText(words.paid)).toBeVisible({ timeout: 15_000 })
    await expectGoodPage(tablet)
  })
}
