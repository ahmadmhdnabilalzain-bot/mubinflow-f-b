import { catalogApi, guestOrderingApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

test('a dish is translated, approved and then read by a guest in that language', async ({
  page,
  browser,
}) => {
  const company = await signUp(page)
  await stockVenue(company)
  const branchId = company.branchId
  await api(page.request, guestOrderingApi.saveShop, { body: { enabled: true }, branchId })

  await page.goto('/menu/translations')
  await page.getByRole('button', { name: 'Русский' }).click()
  await page.getByLabel('Translation of Latte').fill('Латте')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('button', { name: 'Approve 1 draft' })).toBeEnabled()

  const guest = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  await guest.goto(`/order/${branchId}`)
  await guest.getByRole('combobox', { name: 'Menu language' }).selectOption('ru')
  await expect(guest.getByRole('button', { name: /^Latte/ })).toBeVisible()

  await page.getByRole('button', { name: 'Approve 1 draft' }).click()
  await expect(page.getByText('Approved', { exact: true })).toBeVisible()
  await expectGoodPage(page)

  await guest.reload()
  await guest.getByRole('button', { name: /^Латте/ }).click()
  // Warnings are from the fixed list, with the English beside them.
  await expect(guest.getByRole('dialog')).toContainText('Молоко · Milk')
  await expectGoodPage(guest)
  await page.screenshot({ path: '.data/shots/translations.png' })
  await guest.screenshot({ path: '.data/shots/translations-guest.png' })
  const rows = await api(page.request, catalogApi.translations, { query: { lang: 'ru' } })
  expect(rows.filter((r) => r.status === 'approved')).toHaveLength(1)
})

test('the menu languages page reads in Arabic', async ({ page }) => {
  const company = await signUp(page)
  await stockVenue(company)
  await useArabic(page)
  await page.goto('/menu/translations')
  await expect(page.getByRole('heading', { name: 'لغات القائمة' })).toBeVisible()
  await expectGoodPage(page)
})
