import { catalogApi, guestOrderingApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

for (const lang of ['en', 'ar'] as const) {
  test(`a phone shows a price per kilogram as one, and takes a set step of two (${lang})`, async ({
    page,
    browser,
  }) => {
    const company = await signUp(page)
    const { menu } = await stockVenue(company)
    await api(page.request, guestOrderingApi.saveShop, {
      body: { enabled: true },
      branchId: company.branchId,
    })
    const { id, ...lunch } = await api(page.request, catalogApi.getItem, {
      params: { id: menu.items.lunch },
    })
    // Two drinks with the lunch.
    await api(page.request, catalogApi.updateItem, {
      params: { id },
      body: {
        ...lunch,
        comboSteps: lunch.comboSteps.map((s) =>
          s.name === 'Drink'
            ? {
                ...s,
                min: 2,
                max: 2,
                choices: [
                  { itemId: menu.items.latte, surchargeFils: 0 },
                  { itemId: menu.items.margherita, surchargeFils: 500 },
                ],
              }
            : s,
        ),
      },
    })

    const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
    const guest = await context.newPage()
    if (lang === 'ar') await useArabic(guest)
    await guest.goto(`/order/${company.branchId}`)
    const words =
      lang === 'en'
        ? {
            steak: /^Steak by weight/,
            perKg: /320\.00\s\/\skg/,
            lunch: /^Lunch set/,
            latte: /^Latte/,
            pizza: /^Margherita/,
            chosen: '2 of 2 chosen',
            add: /^Add ·/,
          }
        : {
            steak: /^ستيك بالوزن/,
            perKg: /320\.00.*للكيلو/,
            lunch: /^وجبة الغداء/,
            latte: /^لاتيه/,
            pizza: /^مارغريتا|^Margherita/,
            chosen: 'المختار: 2 من 2',
            add: /^أضف|^إضافة/,
          }
    await expect(guest.getByRole('button', { name: words.steak })).toContainText(words.perKg)

    await guest.getByRole('button', { name: words.lunch }).click()
    const sheet = guest.getByRole('dialog')
    const add = sheet.getByRole('button', { name: words.add })
    await sheet.getByRole('button', { name: words.latte }).click()
    await expect(sheet.getByRole('button', { name: words.latte })).toHaveAttribute('aria-pressed', 'true')
    await expect(add).toBeDisabled()
    // The second drink of the step, which is the last dish with this name in the sheet.
    await sheet.getByRole('button', { name: words.pizza }).last().click()
    await expect(sheet.getByText(words.chosen)).toBeVisible()
    await expectGoodPage(guest)
    await expect(add).toBeEnabled()
    await add.click()
    await expect(sheet).toBeHidden()
    await context.close()
  })
}
