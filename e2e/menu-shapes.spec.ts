import { aiApi, catalogApi, guestOrderingApi, setupApi, stockApi } from '@mubinflow/contracts'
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

test('a venue chooses how its menu is written, and the phone follows', async ({ page, browser }) => {
  const company = await signUp(page)
  await stockVenue(company)
  await api(page.request, guestOrderingApi.saveShop, { body: { enabled: true }, branchId: company.branchId })
  await page.goto('/menu/menus')
  const card = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Prices, signs and foot note' }) })
  await card.getByLabel('How prices are written').selectOption('number')
  await expect(card.getByLabel('Contains pork (always shown, by law)')).toBeDisabled()
  await card.getByLabel('Letter for Contains alcohol').fill('AL')
  await card.getByLabel('Note at the foot (English)').fill('Please tell us about allergies.')
  await card.getByRole('button', { name: 'Save how menus are written' }).click()
  await expect(page.getByText('Saved', { exact: true }).first()).toBeVisible()
  await expectGoodPage(page)

  const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const guest = await context.newPage()
  await guest.goto(`/order/${company.branchId}`)
  const latte = guest.getByRole('button', { name: /^Latte/ })
  await expect(latte).toContainText('20')
  await expect(latte).not.toContainText('AED 20')
  await expect(guest.getByText('Please tell us about allergies.')).toBeVisible()
  await expectGoodPage(guest)
  await context.close()
})

test('a description is proposed from the recipe and saved only when a person takes it', async ({ page }) => {
  const company = await signUp(page)
  const { menu } = await stockVenue(company)
  const state = await api(page.request, aiApi.state)
  await api(page.request, aiApi.save, { body: { ...state.settings, provider: 'anthropic' } })
  const milk = crypto.randomUUID()
  await api(page.request, stockApi.saveIngredient, {
    params: { id: milk },
    body: { name: 'Fresh milk', nameAr: 'حليب طازج', category: 'other', baseUnit: 'ml' },
  })
  await api(page.request, stockApi.saveRecipe, {
    params: { kind: 'item', id: menu.items.latte },
    body: { outputQty: 1_000, lines: [{ ingredientId: milk, qty: 200_000 }] },
  })

  await page.goto(`/menu/items/${menu.items.latte}`)
  await page.getByText('Description', { exact: true }).first().click()
  await page.getByRole('button', { name: 'Propose a description from the recipe' }).click()
  await page.getByRole('button', { name: 'Use this description' }).click()
  await expect(page.getByLabel('Description (English)')).toHaveValue('Fresh milk')
  await expectGoodPage(page)
  await page.getByRole('button', { name: 'Save item' }).click()
  await expect(page.getByText('Saved', { exact: true }).first()).toBeVisible()
  const saved = await api(page.request, catalogApi.getItem, { params: { id: menu.items.latte } })
  expect(saved.descriptionAr).toBe('حليب طازج')
})

for (const lang of ['en', 'ar'] as const) {
  test(`the starter menu shows what each dish costs, marked as an example (${lang})`, async ({ page }) => {
    const company = await signUp(page, { venueTypes: ['cafe'] })
    await api(page.request, setupApi.takeSample, { branchId: company.branchId })
    if (lang === 'ar') await useArabic(page)
    await page.goto('/stock/recipes')
    const row = page.getByRole('row').filter({ hasText: lang === 'en' ? 'Flat white' : 'فلات وايت' })
    await expect(row).toContainText(lang === 'en' ? 'Example prices' : 'أسعار تقريبية')
    await expect(row).toContainText(/\d\.\d{2}/)
    await expectGoodPage(page)
  })
}
