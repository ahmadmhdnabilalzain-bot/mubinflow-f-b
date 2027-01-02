import { nightlifeApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'

for (const lang of ['en', 'ar'] as const) {
  test(`a coat is taken in without paper and found by the guest's code (${lang})`, async ({
    page,
    browser,
  }) => {
    const words =
      lang === 'ar'
        ? {
            place: 'العلاقة أو الرف',
            give: 'إصدار تذكرة',
            code: 'رمز الضيف',
            close: 'إغلاق',
            find: 'ابحث بالرقم أو السوار أو العلاقة أو الرمز الممسوح',
            held: 'أغراضك في غرفة المعاطف',
          }
        : {
            place: 'Hook or shelf',
            give: 'Give a ticket',
            code: 'Guest code',
            close: 'Close',
            find: 'Find by number, wristband, hook or scanned code',
            held: 'Your things are in the cloakroom',
          }
    const company = await signUp(page, { venueTypes: ['lounge'] })
    const { branchId } = company
    // Somebody else's coat, so that finding has something to leave out.
    await api(page.request, nightlifeApi.takeCoat, { body: { items: 1, place: 'Hook 1' }, branchId })
    if (lang === 'ar') await useArabic(page)
    await page.goto('/pos/cloakroom')
    await page.getByLabel(words.place).fill('Hook 14')
    await page.getByRole('button', { name: words.give }).click()
    await expect(page.getByRole('status').filter({ hasText: '2' })).toBeVisible()
    await page.getByRole('button', { name: words.code }).first().click()
    const dialog = page.getByRole('dialog')
    const url = (await dialog.getByRole('link').getAttribute('href')) ?? ''
    await expectGoodPage(page)
    await dialog.getByRole('button', { name: words.close }).click()

    const guest = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
    if (lang === 'ar') await useArabic(guest)
    await guest.goto(new URL(url).pathname)
    await expect(guest.getByRole('status')).toHaveText(words.held)
    await expectGoodPage(guest)
    await guest.context().close()

    // A scanner types the guest's address into the box.
    await page.getByLabel(words.find).fill(url)
    const found = page.getByRole('listitem').filter({ hasText: 'Hook' })
    await expect(found).toHaveCount(1)
    await expect(found).toContainText('Hook 14')
    await expectGoodPage(page)
  })
}
