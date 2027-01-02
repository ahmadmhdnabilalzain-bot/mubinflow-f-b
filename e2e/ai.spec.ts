import { aiApi, catalogApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

const photo = {
  name: 'menu.png',
  mimeType: 'image/png',
  buffer: Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+P+/HgAFhAJ/wlseKgAAAABJRU5ErkJggg==',
    'base64',
  ),
}

test('a photographed menu is read, checked dish by dish and added', async ({ page }) => {
  await signUp(page)
  await page.goto('/settings/ai')
  await page.getByLabel('Provider').first().selectOption('anthropic')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Ready, with practice')).toBeVisible()
  await expectGoodPage(page)

  await page.goto('/menu/items/import')
  await page.getByLabel('Photo or PDF of the menu').setInputFiles(photo)
  await expect(page.getByText('2 dishes found')).toBeVisible({ timeout: 20_000 })
  const add = page.getByRole('button', { name: 'Add 2 checked dishes' })
  await expect(add).toBeDisabled()

  const [lentil, seafood] = [page.getByTestId('read-dish').nth(0), page.getByTestId('read-dish').nth(1)]
  await lentil.getByLabel('I checked this dish against the paper').check()
  // A dish with no price cannot be ticked until somebody types it.
  await expect(seafood.getByText('No price')).toBeVisible()
  await expect(seafood.getByLabel('I checked this dish against the paper')).toBeDisabled()
  await seafood.getByLabel('Price').fill('32')
  await seafood.getByLabel('I checked this dish against the paper').check()
  await page.screenshot({ path: '.data/shots/menu-reading.png', fullPage: true })
  await expectGoodPage(page)

  await add.click()
  await expect(page.getByText('2 dishes added')).toBeVisible()
  const items = await api(page.request, catalogApi.listItems)
  expect(items.map((i) => [i.name, i.priceFils]).sort()).toEqual([
    ['Practice lentil soup', 1_800],
    ['Practice seafood soup', 3_200],
  ])

  await useArabic(page)
  await page.goto('/menu/items/import')
  await expect(page.getByRole('heading', { name: 'القراءة من صورة أو ملف PDF' })).toBeVisible()
  await expectGoodPage(page)
  await page.screenshot({ path: '.data/shots/menu-reading-ar.png', fullPage: true })
})

test('a language model drafts the menu languages, which wait to be approved', async ({ page }) => {
  const company = await signUp(page)
  await stockVenue(company)
  await api(page.request, aiApi.save, {
    body: { provider: 'anthropic', keySource: 'seller', models: {}, monthlyLimitFils: 5_000 },
  })
  await page.goto('/menu/translations')
  await page.getByRole('button', { name: 'Draft what is missing' }).click()
  await expect(page.getByText(/texts drafted\. Read and approve them/)).toBeVisible({ timeout: 20_000 })
  await expect(page.getByLabel('Translation of Latte')).toHaveValue('[ru] Latte')
  const rows = await api(page.request, catalogApi.translations, { query: { lang: 'ru' } })
  expect(rows.every((r) => r.status === 'draft')).toBe(true)
  await expectGoodPage(page)
  await page.screenshot({ path: '.data/shots/menu-translations-model.png' })
})

test('a note between staff is read in the reader’s own language, with the original beside it', async ({
  page,
}) => {
  await signUp(page)
  await api(page.request, aiApi.save, {
    body: { provider: 'anthropic', keySource: 'seller', models: {}, monthlyLimitFils: 5_000 },
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/my')
  await page.getByRole('button', { name: 'Write a message' }).click()
  await page.getByLabel('Write a message').fill('No onions today')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByTestId('staff-note')).toContainText('No onions today')

  await page.getByRole('combobox').first().selectOption('hi')
  await page.getByRole('button', { name: 'मेरी भाषा में' }).click()
  await expect(page.getByTestId('staff-note')).toContainText('[hi] No onions today', { timeout: 20_000 })
  await expect(page.getByTestId('staff-note')).toContainText('मशीन से अनुवाद')
  await expectGoodPage(page)
  await page.screenshot({ path: '.data/shots/staff-note.png', fullPage: true })
})
