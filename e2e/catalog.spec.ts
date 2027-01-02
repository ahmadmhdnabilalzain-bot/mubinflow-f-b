import { catalogApi, type GroupOption, type ItemInput, identityApi } from '@mubinflow/contracts'
import type { Page } from '@playwright/test'
import { api, expect, expectGoodPage, openFromMenu, signUp, test, useArabic } from './support/fixtures.ts'

const dish = (brandId: string, name: string, nameAr: string, priceFils: number): ItemInput => ({
  brandId,
  name,
  nameAr,
  priceFils,
  type: 'food',
  soldBy: 'portion',
  vatCategory: 'S',
  prepArea: 'kitchen',
  picture: null,
  allergens: [],
  allergensConfirmed: true,
  diets: [],
  tags: [],
  containsAlcohol: false,
  containsPork: false,
  minAge: null,
  calories: null,
  prepMinutes: null,
  barcode: null,
  sku: null,
  notInBranches: [],
  groupIds: [],
  comboSteps: [],
})

const option = (name: string, nameAr: string, priceFils: number, isDefault: boolean): GroupOption => ({
  id: crypto.randomUUID(),
  name,
  nameAr,
  priceFils,
  isDefault,
  maxQty: 1,
  addsAllergens: [],
  removesAllergens: [],
  removesTag: null,
  calories: null,
})

/** A published menu with a few dishes, made over the API. */
async function makeMenu(page: Page) {
  const me = await api(page.request, identityApi.me)
  const brandId = me.brands[0]?.id ?? ''
  const branchId = me.branches[0]?.id ?? ''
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
  const section = await api(page.request, catalogApi.createSection, {
    params: { id: menu.id },
    body: { name: 'Mains', nameAr: 'الأطباق الرئيسية' },
  })
  const size = crypto.randomUUID()
  await api(page.request, catalogApi.saveGroup, {
    params: { id: size },
    body: {
      name: 'Size',
      nameAr: 'الحجم',
      kind: 'size',
      min: 1,
      max: 1,
      options: [option('Regular', 'عادي', 0, true), option('Large', 'كبير', 800, false)],
    },
  })
  const add = async (name: string, nameAr: string, price: number, extra: Partial<ItemInput> = {}) =>
    api(page.request, catalogApi.createItem, {
      body: { ...dish(brandId, name, nameAr, price), ...extra, sectionId: section.id },
    })
  const machboos = await add('Chicken machboos', 'مجبوس دجاج', 4200, {
    description: 'Rice cooked with chicken, dried lime and spices.',
    descriptionAr: 'أرز مطبوخ مع الدجاج واللومي والبهارات.',
    allergens: ['tree_nuts'],
    calories: 720,
    groupIds: [size],
  })
  const hammour = await add('Grilled hammour', 'هامور مشوي', 7800, { allergens: ['fish'] })
  await add('Lamb ouzi', 'أوزي لحم', 9500, { allergens: ['tree_nuts', 'milk'] })
  await api(page.request, catalogApi.publishMenu, { params: { id: menu.id } })
  return { brandId, branchId, menuId: menu.id, sectionId: section.id, itemId: machboos.id, other: hammour.id }
}

test('an owner builds a menu, is told what is missing and publishes it', async ({ page }) => {
  await signUp(page)
  await page.goto('/')
  await openFromMenu(page, 'Menu', 'Menus')
  await page.getByRole('button', { name: 'New menu' }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name (English)').fill('Main menu')
  await dialog.getByLabel('Name (Arabic)').fill('القائمة الرئيسية')
  await dialog.getByRole('button', { name: 'Create menu' }).click()
  await expect(page.getByRole('heading', { name: /Main menu/ })).toBeVisible()

  await page.getByRole('button', { name: 'Add a section' }).click()
  await page.getByRole('dialog').getByLabel('Name (English)').fill('Mains')
  await page.getByRole('dialog').getByLabel('Name (Arabic)').fill('الأطباق الرئيسية')
  await page.getByRole('dialog').getByRole('button', { name: 'Save section' }).click()
  await page.getByRole('button', { name: 'New item here' }).click()

  await page.getByLabel('Name (English)').fill('Chicken machboos')
  await page.getByLabel('Price (AED)').fill('42')
  await expect(page.getByTestId('phone-preview')).toContainText('Chicken machboos')
  await page.getByRole('button', { name: 'Save item' }).click()

  await expect(page.getByTestId('check-list')).toContainText('Add the Arabic name')
  await expect(page.getByTestId('check-list')).toContainText('Check allergens, pork and alcohol')
  await expect(page.getByRole('button', { name: 'Publish' })).toBeDisabled()

  const problem = page
    .getByTestId('check-list')
    .getByRole('listitem')
    .filter({ hasText: 'Add the Arabic name' })
  await problem.getByRole('link', { name: 'Chicken machboos' }).click()
  await page.getByLabel('Name (Arabic)').fill('مجبوس دجاج')
  await page.getByRole('button', { name: 'Tree nuts', exact: true }).click()
  await page.getByLabel('I have checked allergens, pork and alcohol').click()
  await page.getByRole('button', { name: 'Save item' }).click()
  await expect(page.getByText('Saved').first()).toBeVisible()
  // The form starts again from what was saved, so a second change is accepted.
  await page.getByLabel('Price (AED)').fill('42.00')
  await page.getByRole('button', { name: 'Save item' }).click()
  await expect(page.getByText('Someone else changed this')).toHaveCount(0)
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await page.getByRole('button', { name: 'Publish' }).click()
  await expect(page.getByText('Published', { exact: true }).first()).toBeVisible()

  const popup = page.waitForEvent('popup')
  await page.getByRole('link', { name: 'Printable menu' }).click()
  const sheet = await popup
  await expect(sheet.getByText('مجبوس دجاج')).toBeVisible()
  await expect(sheet.getByText('Contains: Tree nuts')).toBeVisible()
  await expect(sheet.getByText('AED 42.00')).toBeVisible()
})

test('the kitchen marks a dish sold out, counts the last portions and brings it back', async ({ page }) => {
  await signUp(page)
  await makeMenu(page)
  await page.goto('/sold-out')
  const tile = page.getByRole('listitem', { name: 'Grilled hammour' })
  await tile.getByRole('button', { name: 'Sold out' }).click()
  await expect(tile.getByRole('button', { name: 'Back on' })).toBeVisible()
  await tile.getByRole('button', { name: 'Back on' }).click()
  await expect(tile.getByRole('button', { name: 'Sold out' })).toBeVisible()

  await tile.getByRole('button', { name: 'More' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'One less' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Start counting' }).click()
  await expect(tile.getByText('4 left')).toBeVisible()
})

test('a manager runs a happy hour and raises prices after seeing them', async ({ page }) => {
  await signUp(page)
  await makeMenu(page)
  await page.goto('/menu/prices')
  await page.getByRole('button', { name: 'New offer or price' }).click()
  const panel = page.getByRole('dialog')
  await panel.getByLabel('Name (English)').fill('Happy hour')
  await panel.getByLabel('Percent').fill('20')
  await panel.getByRole('button', { name: 'Food', exact: true }).click()
  await panel.getByRole('button', { name: 'Save offer' }).click()
  await expect(page.getByRole('row', { name: /Happy hour.*On now/ })).toBeVisible()

  await page.getByRole('tab', { name: 'Change many prices' }).click()
  await page.getByLabel('Percent').fill('10')
  await page.getByRole('button', { name: 'Show new prices' }).click()
  await expect(page.getByText('stay as they are')).toBeVisible()
  await expect(page.getByRole('row', { name: /Grilled hammour.*78\.00.*85\.75/ })).toBeVisible()
  await page.getByRole('button', { name: 'Change 3 prices' }).click()
  await expect(page.getByText('3 prices changed', { exact: true })).toBeVisible()
  await page.getByRole('tab', { name: 'Price history' }).click()
  await expect(page.getByRole('row', { name: /Grilled hammour.*85\.75/ })).toBeVisible()
})

test('several dishes change at once, and the menu goes back to how it was published', async ({ page }) => {
  await signUp(page)
  await makeMenu(page)
  await page.goto('/menu/items')
  await page.getByRole('button', { name: 'Change several dishes' }).click()
  const panel = page.getByRole('dialog', { name: 'Change several dishes' })
  await panel.getByLabel('All dishes shown').check()
  await panel.getByLabel('New price (AED)').fill('30')
  await panel.getByRole('button', { name: 'Change 3 dishes now' }).click()
  await expect(page.getByText('3 dishes changed', { exact: true })).toBeVisible()
  await expect(page.getByRole('row', { name: /Grilled hammour.*30\.00/ })).toBeVisible()

  // The same again, for a day to come: it waits, and can be called off.
  await page.getByRole('button', { name: 'Change several dishes' }).click()
  await panel.getByLabel('All dishes shown').check()
  await panel.getByRole('button', { name: 'Vegan', exact: true }).click()
  await panel.getByLabel('On this day').fill('2099-01-01')
  await panel.getByRole('button', { name: 'Plan it for 3 dishes' }).click()
  await page.getByRole('button', { name: 'Do not make it' }).click()
  await expect(page.getByRole('button', { name: 'Do not make it' })).toHaveCount(0)

  await page.goto('/menu/menus')
  await page.getByRole('link', { name: /Main menu/ }).click()
  await page.getByRole('button', { name: 'What changed' }).click()
  const changed = page.getByRole('dialog', { name: 'Changed since publishing' })
  await expect(changed.getByRole('listitem').filter({ hasText: 'Grilled hammour' })).toContainText('78.00')
  await changed.getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('button', { name: 'Earlier versions' }).click()
  await page.getByRole('button', { name: 'Go back to this' }).click()
  await page.getByRole('dialog').last().getByRole('button', { name: 'Go back to this' }).click()
  await expect(page.getByText('The menu is back as it was').first()).toBeVisible()
  await expect(page.getByText('AED 78.00')).toBeVisible()

  await page.getByRole('button', { name: 'Back to draft' }).click()
  await page.getByRole('button', { name: 'Publish' }).click()
  const publishing = page.getByRole('dialog', { name: 'Publish this menu' })
  await expect(publishing).toContainText('Nothing has changed.')
  await publishing.getByRole('button', { name: 'Publish' }).click()
  await expect(page.getByText('Published', { exact: true }).first()).toBeVisible()
})

test('a list from Excel is checked row by row before it is saved', async ({ page }) => {
  await signUp(page)
  await page.goto('/menu/items')
  await page.getByRole('button', { name: 'Import from Excel' }).click()
  const csv = 'Name (English),Name (Arabic),Price (AED)\nKarak tea,شاي كرك,5\nRegag,رقاق,twelve\n'
  await page
    .getByLabel(/Excel or CSV file/)
    .setInputFiles({ name: 'menu.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  await page.getByRole('button', { name: 'Check the rows' }).click()
  await expect(page.getByRole('status')).toContainText('1 row is ready.')
  await expect(page.getByRole('row', { name: /Regag.*not a price/ })).toBeVisible()
  expect(await api(page.request, catalogApi.listItems)).toEqual([])
  await page.getByRole('button', { name: 'Import 1 row' }).click()
  await expect(page.getByRole('status')).toContainText('1 row imported.')
  expect((await api(page.request, catalogApi.listItems)).map((i) => i.name)).toEqual(['Karak tea'])
})

// A one pixel PNG.
const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

test('a manager adds a picture, extras and a set menu, and changes the order of a section', async ({
  page,
}) => {
  await signUp(page)
  const made = await makeMenu(page)
  await page.goto(`/menu/items/${made.other}`)
  await page
    .locator('input[type="file"]')
    .setInputFiles({ name: 'hammour.png', mimeType: 'image/png', buffer: PIXEL })
  await expect(page.getByLabel('Where is it from?')).toBeVisible()

  await page.getByText('Sizes, choices and extras').click()
  await page.getByRole('button', { name: 'New group' }).click()
  const group = page.getByRole('dialog')
  await group.getByLabel('Name (English)').fill('Side dish')
  await group.getByLabel('Name (Arabic)').fill('الطبق الجانبي')
  await group.getByLabel('Option 1 (English)').fill('White rice')
  await group.getByLabel('Option 1 (Arabic)').fill('أرز أبيض')
  await group.getByRole('button', { name: 'Save group' }).click()
  await expect(group).toHaveCount(0)
  await page.getByRole('button', { name: 'Save item' }).click()
  await expect(page.getByText('Saved', { exact: true }).first()).toBeVisible()
  await expect(page.getByTestId('phone-preview')).toContainText('White rice')

  await page.goto('/menu/items/new')
  await page.getByLabel('Name (English)').fill('Family meal')
  await page.getByLabel('Price (AED)').fill('150')
  await page.getByText('Set menu', { exact: true }).click()
  await page.getByRole('button', { name: 'Add a step' }).click()
  await page.getByLabel('Step 1 name (English)').fill('Main dish')
  await page.getByLabel('Add a dish to step 1').selectOption({ label: 'Grilled hammour' })
  await page.getByRole('button', { name: 'Save item' }).click()
  await expect(page.getByRole('heading', { name: 'Family meal' })).toBeVisible()

  await page.goto(`/menu/menus/${made.menuId}`)
  await page.getByRole('button', { name: 'Move Grilled hammour up' }).click()
  await expect
    .poll(async () => {
      const menu = await api(page.request, catalogApi.getMenu, { params: { id: made.menuId } })
      return menu.sections[0]?.items[0]?.name
    })
    .toBe('Grilled hammour')
})

test('a restaurant that writes in Arabic adds a dish without inventing an English name', async ({ page }) => {
  await signUp(page)
  await makeMenu(page)
  await useArabic(page)
  await page.goto('/menu/items/new')
  await page.getByLabel('الاسم (بالعربية)').fill('كبسة لحم')
  await page.getByLabel('السعر (درهم)').fill('60')
  await page.getByRole('button', { name: 'حفظ الصنف' }).click()
  await expect(page.getByRole('heading', { name: 'كبسة لحم' })).toBeVisible()

  // Opened again, the English box is empty and can be filled whenever somebody knows it.
  await page.reload()
  await expect(page.getByLabel('الاسم (بالعربية)')).toHaveValue('كبسة لحم')
  await expect(page.getByLabel('الاسم (بالإنجليزية)')).toHaveValue('')
  await page.getByLabel('الاسم (بالإنجليزية)').fill('Lamb kabsa')
  await page.getByRole('button', { name: 'حفظ الصنف' }).click()
  await expect(page.getByText('تم الحفظ', { exact: true }).first()).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('الاسم (بالإنجليزية)')).toHaveValue('Lamb kabsa')

  // Where Arabic exists, an Arabic screen shows it: the menu sections and the company's own name.
  await page.goto('/menu/items')
  await expect(page.getByRole('row', { name: /هامور مشوي/ })).toContainText('الأطباق الرئيسية')
  const { company } = await api(page.request, identityApi.me)
  await api(page.request, identityApi.updateCompany, {
    body: { ...company, legalNameAr: 'شركة مائدة الزعفران', tradeLicenceNo: company.tradeLicenceNo },
  })
  await page.goto('/')
  await expect(page.getByText('شركة مائدة الزعفران').first()).toBeVisible()
})

for (const lang of ['en', 'ar'] as const) {
  test(`every menu screen is accessible and fits a phone (${lang})`, async ({ page }) => {
    test.slow()
    await signUp(page)
    const made = await makeMenu(page)
    if (lang === 'ar') await useArabic(page)
    const paths = [
      '/menu/menus',
      `/menu/menus/${made.menuId}`,
      '/menu/items',
      `/menu/items/${made.itemId}`,
      '/menu/items/new',
      '/menu/options',
      '/menu/prices',
      '/menu/items/import',
      '/sold-out',
      `/print/menu/${made.menuId}`,
    ]
    for (const size of [
      { width: 1366, height: 768 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(size)
      for (const path of paths) {
        await page.goto(path)
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
        await expect(page.getByText(lang === 'en' ? 'Loading' : 'جارٍ التحميل')).toHaveCount(0)
        await expectGoodPage(page)
      }
    }
  })
}

test('a menu pasted as text is read into rows and checked like a file', async ({ page }) => {
  await signUp(page)
  await makeMenu(page)
  await page.goto('/menu/items/import')
  await page
    .getByLabel('Or paste the menu as text')
    .fill('SOUPS\nLentil soup شوربة عدس ...... AED 22\nTomato soup 19.50')
  await page.getByRole('button', { name: 'Read this text' }).click()
  await page.getByRole('button', { name: 'Check the rows' }).click()
  await expect(page.getByRole('row', { name: /Lentil soup.*22\.00/ })).toBeVisible()
  await expect(page.getByRole('row', { name: /Tomato soup.*19\.50/ })).toBeVisible()
})
