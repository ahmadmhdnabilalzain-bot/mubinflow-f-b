import { catalogApi, identityApi, libraryApi, stockApi } from '@mubinflow/contracts'
import type { Page } from '@playwright/test'
import { api, expect, expectGoodPage, openFromMenu, signUp, test, useArabic } from './support/fixtures.ts'

async function makeMenu(page: Page) {
  const me = await api(page.request, identityApi.me)
  const brandId = me.brands[0]?.id ?? ''
  const menu = await api(page.request, catalogApi.createMenu, {
    body: {
      brandId,
      name: 'Main menu',
      nameAr: 'القائمة الرئيسية',
      channels: [],
      branchIds: null,
      schedule: null,
    },
  })
  return { brandId, menuId: menu.id }
}

test('an owner takes dishes from the library, prices them and gets a menu with recipes', async ({ page }) => {
  await signUp(page)
  const { menuId } = await makeMenu(page)
  await page.goto('/')
  await openFromMenu(page, 'Menu', 'Dish library')

  // A company without the licences is not offered those courses at all.
  await expect(page.getByRole('button', { name: 'Hot drinks', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Shisha', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Bar', exact: true })).toHaveCount(0)
  const search = page.getByLabel('Search dishes and drinks')
  // Typed as people type: a spelling of their own, and Arabic.
  await search.fill('humus')
  await page.getByRole('button', { name: 'Hummus حمّص', exact: true }).click()
  await search.fill('marg')
  await page.getByRole('button', { name: /^Margherita pizza/ }).click()
  await search.fill('شاي كرك')
  await page.getByRole('button', { name: /^Karak tea/ }).click()
  await expect(page.getByRole('status').filter({ hasText: 'chosen' })).toHaveText('3 dishes chosen')
  await page.getByRole('button', { name: 'Set prices' }).click()

  const add = page.getByRole('button', { name: 'Add 3 dishes' })
  await expect(add).toBeDisabled()
  await page.getByLabel('Price (AED) Margherita pizza').fill('46')
  await page.getByLabel('One price for the rest (AED)').fill('12')
  await page.getByRole('button', { name: 'Fill empty prices' }).click()
  await expect(page.getByLabel('Price (AED) Karak tea')).toHaveValue('12.00')
  // The facts of each dish can be opened and corrected.
  const margherita = page.getByRole('listitem').filter({ hasText: 'Margherita pizza' }).first()
  await margherita.getByText('about 1015 kcal').click()
  await margherita.getByLabel('Calories per portion').fill('990')
  // The usual sizes and extras come with suggested prices that are the owner's to change.
  await page.getByLabel('Size: extra price of Large (AED)').first().fill('5')
  await page.getByLabel('I have checked the allergens, pork, alcohol and calories of these dishes').click()
  await add.click()

  await expect(page.getByText('3 dishes added')).toBeVisible()
  await expect(page.getByText('3 starter recipes saved')).toBeVisible()
  await page.getByRole('link', { name: 'Open the menu' }).click()
  await expect(
    page.getByRole('region', { name: 'Main dishes' }).getByRole('link', { name: 'Margherita pizza' }),
  ).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Hot drinks' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Publish' })).toBeEnabled()

  const items = await api(page.request, catalogApi.listItems)
  expect(items.map((i) => [i.name, i.priceFils]).sort()).toEqual([
    ['Hummus', 1_200],
    ['Karak tea', 1_200],
    ['Margherita pizza', 4_600],
  ])
  expect(items.find((i) => i.name === 'Margherita pizza')?.calories).toBe(990)
  const groups = await api(page.request, catalogApi.listGroups)
  expect(
    groups
      .flatMap((g) => g.options)
      .filter((o) => o.name === 'Large')
      .map((o) => o.priceFils),
  ).toContain(500)
  const stock = await api(page.request, stockApi.list, {
    branchId: (await api(page.request, identityApi.me)).branches[0]?.id ?? '',
  })
  expect(stock.map((s) => s.name)).toContain('Pizza dough')
  expect(menuId).toBeTruthy()

  // Taken once, it is not offered again.
  await page.goto('/menu/library')
  await page.getByLabel('Search dishes and drinks').fill('hummus')
  await expect(page.getByRole('button', { name: /^Hummus.*On your list/s })).toBeDisabled()
})

test('a dish being typed in can be filled from the library, keeping its price', async ({ page }) => {
  await signUp(page)
  await page.goto('/menu/items/new')
  await page.getByLabel('Price (AED)').fill('39')
  await page.getByRole('button', { name: 'Pick from the dish library' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Search dishes and drinks').fill('shwarma chiken')
  await dialog.getByRole('button', { name: /^Chicken shawarma plate/ }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByLabel('Name (English)')).toHaveValue('Chicken shawarma plate')
  await expect(page.getByLabel('Name (Arabic)')).toHaveValue('صحن شاورما دجاج')
  await expect(page.getByLabel('Price (AED)')).toHaveValue('39.00')
  await expect(page.getByTestId('phone-preview')).toContainText('Chicken shawarma plate')
  await page.getByRole('button', { name: 'Save item' }).click()
  await expect(page.getByRole('heading', { name: 'Chicken shawarma plate' })).toBeVisible()
  const [item] = await api(page.request, catalogApi.listItems)
  expect(item).toMatchObject({ allergensConfirmed: false, priceFils: 3_900 })
  // The library has no photo of it yet, and nothing is drawn instead.
  expect(item?.picture).toBeNull()
})

/** A plain picture as a camera would send it, made in the browser. */
const photo = async (page: Page) =>
  Buffer.from(
    await page.evaluate(() => {
      const canvas = document.createElement('canvas')
      canvas.width = 1200
      canvas.height = 800
      const draw = canvas.getContext('2d') as CanvasRenderingContext2D
      draw.fillStyle = '#403020'
      draw.fillRect(0, 0, 1200, 800)
      draw.fillStyle = '#e0a040'
      draw.beginPath()
      draw.arc(400, 400, 250, 0, Math.PI * 2)
      draw.fill()
      return canvas.toDataURL('image/jpeg').split(',')[1] ?? ''
    }),
    'base64',
  )

test.describe('on a phone', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } })
  test('an owner adds their own photos: one from the camera, several at once by file name', async ({
    page,
  }) => {
    await signUp(page)
    const { brandId } = await makeMenu(page)
    await api(page.request, libraryApi.add, {
      body: {
        brandId,
        menuId: null,
        sectionId: null,
        confirmed: true,
        recipes: false,
        ingredients: [],
        options: false,
        groups: [],
        dishes: [
          { key: 'hummus', priceFils: 2_000 },
          { key: 'falafel', priceFils: 1_800 },
        ],
      },
    })
    const items = async () =>
      Object.fromEntries((await api(page.request, catalogApi.listItems)).map((i) => [i.name, i]))
    const before = await items()

    await page.goto(`/menu/items/${before.Hummus?.id}`)
    const image = { mimeType: 'image/jpeg', buffer: await photo(page) }
    await page.locator('input[capture]').setInputFiles({ name: 'IMG_1.jpg', ...image })
    // Cropped and brightened; the one as taken can be had back.
    await expect(page.getByRole('button', { name: 'Use the photo as taken' })).toBeVisible()
    await page.getByRole('button', { name: 'Save item' }).click()
    await expect(page.getByText('Saved', { exact: true }).first()).toBeVisible()
    expect((await items()).Hummus?.picture?.fileId).not.toBe(before.Hummus?.picture?.fileId)

    await page.goto('/menu/items')
    await page.getByRole('link', { name: 'Add photos' }).click()
    await page.getByLabel('Choose photos').setInputFiles([
      { name: 'falafel.jpg', ...image },
      { name: 'IMG_2.jpg', ...image },
    ])
    await expect(page.getByLabel('Dish for falafel.jpg')).toHaveValue(before.Falafel?.id ?? '')
    await expect(page.getByText('1 photo needs a dish chosen')).toBeVisible()
    await page.getByRole('button', { name: 'Save 1 photo' }).click()
    await expect(page.getByText('1 photo saved')).toBeVisible()
    expect((await items()).Falafel?.picture?.fileId).not.toBe(before.Falafel?.picture?.fileId)
  })
})

for (const lang of ['en', 'ar'] as const) {
  test(`the library screens are accessible and fit a phone (${lang})`, async ({ page }) => {
    test.slow()
    await signUp(page)
    await makeMenu(page)
    if (lang === 'ar') await useArabic(page)
    const ar = lang === 'ar'
    for (const size of [
      { width: 1366, height: 768 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(size)
      await page.goto('/menu/library')
      const search = page.getByLabel(ar ? 'ابحث في الأطباق والمشروبات' : 'Search dishes and drinks')
      await search.fill('kunafa')
      const card = page.getByRole('button', { name: ar ? /^كنافة بالجبن/ : /^Cheese kunafa/ })
      await expect(card).toBeVisible()
      await expectGoodPage(page)
      await card.click()
      await page.getByRole('button', { name: ar ? 'تحديد الأسعار' : 'Set prices' }).click()
      await expect(page.getByRole('heading', { name: ar ? 'الوصفات' : 'Recipes' })).toBeVisible()
      // The typical cost and price are shown, called estimates, and taken only when asked.
      await expect(
        page.getByText(ar ? /تقدير لمنشأة مثل منشأتك/ : /Estimate for a place like yours/),
      ).toBeVisible()
      const price = page.getByLabel(ar ? /^السعر/ : /^Price \(AED\) Cheese kunafa/).first()
      await expect(price).toHaveValue('')
      await page
        .getByRole('button', {
          name: ar ? 'استخدم الأسعار التقديرية للخانات الفارغة' : 'Use the estimated prices for empty ones',
        })
        .click()
      await expect(price).toHaveValue(/^\d+\.00$/)
      // Opened, so that what is folded away is checked too.
      for (const fold of await page.locator('details > summary').all()) await fold.click()
      await expectGoodPage(page)

      await page.goto('/menu/items/new')
      await page
        .getByRole('button', { name: ar ? 'اختيار من مكتبة الأطباق' : 'Pick from the dish library' })
        .click()
      await expect(page.getByRole('dialog').getByRole('listitem').first()).toBeVisible()
      await expectGoodPage(page)

      await page.goto('/menu/photos')
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await page
        .getByLabel(ar ? 'اختيار الصور' : 'Choose photos')
        .setInputFiles({ name: 'kunafa.jpg', mimeType: 'image/jpeg', buffer: await photo(page) })
      await expect(page.locator('select').last()).toBeVisible()
      await expectGoodPage(page)
    }
  })
}
