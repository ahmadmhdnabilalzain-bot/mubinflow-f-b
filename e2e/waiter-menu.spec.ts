import { floorApi, guestOrderingApi, identityApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'

const WORDS = {
  en: {
    menu: 'Menu',
    find: 'Find a page',
    tables: 'Tables',
    till: 'Till',
    calls: 'Calls',
    theirs: 'Your table',
    call: 'Call a waiter',
    asks: 'Table 1 calls a waiter',
    done: 'Done',
    none: 'Nobody is calling',
  },
  ar: {
    menu: 'القائمة',
    find: 'ابحث عن صفحة',
    tables: 'الطاولات',
    till: 'جهاز البيع',
    calls: 'النداءات',
    theirs: 'طاولتك',
    call: 'اطلب النادل',
    asks: 'الطاولة 1 تطلب النادل',
    done: 'تم',
    none: 'لا أحد ينادي',
  },
} satisfies Record<'en' | 'ar', Record<string, string>>

for (const language of ['en', 'ar'] as const) {
  test(`a waiter with many pages still finds tables, till and calls at once (${language})`, async ({
    page,
    browser,
  }) => {
    const words = WORDS[language]
    // A hotel with most kinds of outlet: enough pages for the menu of a waiter to fold.
    const { branchId } = await signUp(page, {
      venueTypes: ['restaurant', 'cafe', 'nightclub', 'hotel_outlet', 'beach_club', 'bakery', 'catering'],
    })
    await api(page.request, floorApi.quickSetup, {
      body: { areas: [{ name: 'Hall', count: 1, seats: 4 }] },
      branchId,
    })
    await api(page.request, guestOrderingApi.saveSettings, {
      body: { tableCheck: 'none', defaultMode: 'order', areaModes: {}, callWaiter: true, venueUrl: null },
      branchId,
    })
    const email = `waiter-${crypto.randomUUID().slice(-12)}@example.com`
    const password = 'correct horse battery'
    await api(page.request, identityApi.createUser, {
      body: {
        name: 'Sara',
        email,
        password,
        language,
        roles: [{ branchId: null, builtinRole: 'waiter', roleId: null }],
      },
    })

    const waiter = await (await browser.newContext()).newPage()
    if (language === 'ar') await useArabic(waiter)
    await api(waiter.request, identityApi.login, { body: { email, password } })
    await waiter.goto('/')
    const menu = waiter.getByRole('navigation', { name: words.menu })
    // The finder is only there when the menu is folded.
    await expect(menu.getByLabel(words.find)).toBeVisible()
    for (const name of [words.tables, words.till, words.calls]) {
      await expect(menu.getByRole('link', { name, exact: true })).toBeVisible()
    }

    // On a short screen, with the list scrolled to its end, the three stay where they are.
    await waiter.setViewportSize({ width: 1280, height: 420 })
    await menu.locator('button[aria-expanded]').first().click()
    await menu.locator('button[aria-expanded]').last().scrollIntoViewIfNeeded()
    for (const name of [words.tables, words.till, words.calls]) {
      await expect(menu.getByRole('link', { name, exact: true })).toBeInViewport()
    }
    await waiter.setViewportSize({ width: 1280, height: 720 })

    const [card] = await api(page.request, floorApi.qrCards, { branchId })
    const guest = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
    if (language === 'ar') await useArabic(guest)
    await guest.goto(new URL(card?.url ?? '').pathname)
    await guest.getByRole('button', { name: words.theirs, exact: true }).click()
    await guest.getByRole('button', { name: words.call, exact: true }).click()

    // The number of tables waiting stands beside the name.
    const calls = menu.getByRole('link', { name: new RegExp(`^${words.calls}`) })
    await expect(calls).toContainText('1')
    await calls.click()
    await expect(waiter).toHaveURL(/\/pos\/calls$/)
    await expect(waiter.getByText(words.asks)).toBeVisible()
    await expectGoodPage(waiter)
    await waiter.getByRole('button', { name: words.done, exact: true }).click()
    await expect(waiter.getByText(words.none)).toBeVisible()
  })
}
