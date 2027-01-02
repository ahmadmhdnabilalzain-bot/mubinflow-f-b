import { guestOrderingApi, guestsApi } from '@mubinflow/contracts'
import type { Page } from '@playwright/test'
import { api, expect, expectGoodPage, signUp, test } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

/** Set MF_LOOK to a folder to keep pictures of these journeys and look at them. */
const look = async (page: Page, name: string) => {
  if (process.env.MF_LOOK) await page.screenshot({ path: `${process.env.MF_LOOK}/${name}.png` })
}

async function venue(page: Page) {
  const company = await signUp(page)
  await stockVenue(company)
  const {
    url: _url,
    paused: _paused,
    busy: _busy,
    ...shop
  } = await api(page.request, guestOrderingApi.getShop, { branchId: company.branchId })
  await api(page.request, guestOrderingApi.saveShop, {
    body: { ...shop, enabled: true, pickup: true },
    branchId: company.branchId,
  })
  await api(page.request, guestsApi.saveMarketingSettings, {
    body: { from: '09:00', to: '18:00', maxPerWeek: 2, approvalConfirmed: true },
  })
  return company
}

for (const arabic of [false, true]) {
  const words = arabic
    ? {
        dish: 'لاتيه',
        card: 'بطاقة الولاء',
        offline: 'لا يمكن الطلب أو الإرسال حتى يعود الاتصال',
        been: 'زرتنا من قبل؟',
        offers: 'استلموا عروضنا هنا',
        agree: 'أوافق على استلام العروض',
      }
    : {
        dish: 'Latte',
        card: 'Loyalty card',
        offline: 'Nothing can be ordered or sent until you are connected',
        been: 'Been here before?',
        offers: 'Get our offers here',
        agree: 'I agree to receive offers',
      }
  test(`the shop installs as the venue’s app and shows the last menu without a connection (${arabic ? 'ar' : 'en'})`, async ({
    page,
    browser,
  }) => {
    const company = await venue(page)
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      locale: arabic ? 'ar-AE' : 'en-AE',
      permissions: ['notifications'],
    })
    const guest = await context.newPage()
    await guest.goto(`/order/${company.branchId}`)
    await expect(guest.getByRole('button', { name: new RegExp(`^${words.dish}`) })).toBeVisible()

    // The page names its own app, with the venue's name and icons that open.
    const href = await guest.locator('link[rel="manifest"]').getAttribute('href')
    const manifest = await (await guest.request.get(href ?? '')).json()
    expect(manifest.start_url).toBe(`/order/${company.branchId}`)
    expect((await guest.request.get(manifest.icons[0].src)).headers()['content-type']).toBe('image/png')
    await expect(guest.getByRole('link', { name: words.card })).toBeVisible()
    await look(guest, `${arabic ? 'ar' : 'en'}-phone-app`)
    await expectGoodPage(guest)

    // The pages and their code are kept once the worker is there.
    await expect
      .poll(() =>
        guest.evaluate(async () =>
          (await (await caches.open('mf-guest-v1')).keys()).map((r) => new URL(r.url).pathname),
        ),
      )
      .toContain(`/order/${company.branchId}`)

    await context.setOffline(true)
    await guest.reload()
    await expect(guest.getByText(words.offline, { exact: false })).toBeVisible()
    await guest.getByRole('button', { name: new RegExp(`^${words.dish}`) }).click()
    // Nothing that could look like ordering.
    await expect(guest.getByRole('dialog').getByRole('button', { name: /^(Add|أضف)/ })).toHaveCount(0)
    await look(guest, `${arabic ? 'ar' : 'en'}-phone-app-offline`)
    await context.setOffline(false)
    await context.close()
  })
}
