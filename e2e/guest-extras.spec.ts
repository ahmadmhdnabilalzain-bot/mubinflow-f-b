import { BookingRules, catalogApi, floorApi, reservationsApi } from '@mubinflow/contracts'
import type { Browser, Page } from '@playwright/test'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

/** The small things a guest meets on their own phone: docs/EXTRAS.md, part of the guest. */

const PHONE = { width: 390, height: 844 }

async function venue(page: Page) {
  const company = await signUp(page)
  const { menu, tables } = await stockVenue(company)
  const cards = await api(page.request, floorApi.qrCards, { branchId: company.branchId })
  const address = (table: string | undefined) =>
    new URL(cards.find((c) => c.tableId === table)?.url ?? '').pathname
  return { company, menu, tables, address }
}

async function phone(browser: Browser, arabic = false) {
  const page = await (await browser.newContext({ viewport: PHONE })).newPage()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  if (arabic) await useArabic(page)
  return { page, errors }
}

const dish = (page: Page, name: string) => page.getByRole('button', { name: new RegExp(`^${name}`) })
const dialog = (page: Page) => page.getByRole('dialog')
const contains = (page: Page) => dialog(page).getByTestId('contains')

test('building a dish changes its price, calories and allergens at once', async ({ page, browser }) => {
  const { company, menu, tables, address } = await venue(page)
  const detail = await api(page.request, catalogApi.getItem, {
    branchId: company.branchId,
    params: { id: menu.items.margherita },
  })
  await api(page.request, catalogApi.updateItem, {
    branchId: company.branchId,
    params: { id: menu.items.margherita },
    body: { ...detail, calories: 800 } as never,
  })
  const groups = await api(page.request, catalogApi.listGroups, { branchId: company.branchId })
  const calories: Record<string, number> = { 'Extra cheese': 120, 'Cashew pesto': 90, 'No onion': -15 }
  for (const { id, usedBy: _, ...group } of groups) {
    await api(page.request, catalogApi.saveGroup, {
      branchId: company.branchId,
      params: { id },
      body: { ...group, options: group.options.map((o) => ({ ...o, calories: calories[o.name] ?? null })) },
    })
  }

  // The owner sees the figure in the editor they typed it in.
  await page.goto('/menu/options')
  await page.getByRole('button', { name: /^Leave out/ }).click()
  await page.getByText('More').first().click()
  await expect(page.getByLabel('Calories of option 1')).toHaveValue('-15')
  await expectGoodPage(page)

  const guest = await phone(browser)
  await guest.page.goto(address(tables.T1))
  await dish(guest.page, 'Margherita').click()
  const add = dialog(guest.page).getByRole('button', { name: /^Add/ })
  await expect(add).toHaveText(/AED\s45\.00/)
  await expect(contains(guest.page)).toHaveText(/Contains: Gluten, Milk.*800\skcal/)
  await dialog(guest.page)
    .getByRole('button', { name: /^Cashew pesto/ })
    .click()
  await expect(add).toHaveText(/AED\s54\.00/)
  await expect(contains(guest.page)).toHaveText(/Tree nuts.*890\skcal/)
  await dialog(guest.page).getByRole('button', { name: 'No onion' }).click()
  await expect(contains(guest.page)).toHaveText(/875\skcal/)
  await expectGoodPage(guest.page)

  const arabic = await phone(browser, true)
  await arabic.page.goto(address(tables.T2))
  await dish(arabic.page, 'مارغريتا').click()
  await expect(contains(arabic.page)).toContainText('800')
  await expectGoodPage(arabic.page)
  expect([...guest.errors, ...arabic.errors]).toEqual([])
})

test('a guest who is not happy reaches the manager with one quiet tap', async ({ page, browser }) => {
  const { tables, address } = await venue(page)
  const guest = await phone(browser)
  await guest.page.goto(address(tables.T1))
  await guest.page.getByRole('button', { name: 'Your table' }).click()
  await guest.page.getByRole('button', { name: 'Not happy? Tell the manager quietly' }).click()
  await expect(guest.page.getByText('The manager has been told and will come to you.')).toBeVisible()
  await expectGoodPage(guest.page)

  // The owner, who answers such guests, sees the table and says they went.
  await page.goto('/pos/calls')
  await expect(page.getByText('Table T1 is not happy: go to them')).toBeVisible()
  await expectGoodPage(page)
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByText('Table T1 is not happy: go to them')).toHaveCount(0)

  const arabic = await phone(browser, true)
  await arabic.page.goto(address(tables.T2))
  await arabic.page.getByRole('button', { name: 'طاولتك' }).click()
  await expect(arabic.page.getByRole('button', { name: 'غير راضٍ؟ أبلغ المدير بهدوء' })).toBeVisible()
  await expectGoodPage(arabic.page)
  expect([...guest.errors, ...arabic.errors]).toEqual([])
})

test('a guest tells what they need once, and it is on the booking and filled in next time', async ({
  page,
  browser,
}) => {
  const { company } = await venue(page)
  await api(page.request, reservationsApi.saveRules, {
    branchId: company.branchId,
    body: BookingRules.parse({ online: true }),
  })
  await page.goto('/settings/bookings')
  await page.getByLabel('Where is the prayer room?').fill('First floor, beside the lifts')
  await page.getByRole('button', { name: 'Save' }).first().click()
  await expect(page.getByText('Saved').first()).toBeVisible()

  const guest = await phone(browser)
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)
  const book = `/book/${company.branchId}?date=${tomorrow}`
  await guest.page.goto(book)
  await guest.page
    .getByRole('button', { name: /^(19|20):00/ })
    .first()
    .click()
  await guest.page.getByLabel('Name', { exact: true }).fill('Mariam')
  await guest.page.getByLabel('Phone', { exact: true }).fill('050 123 4567')
  await guest.page.getByRole('button', { name: 'Step-free, room for a wheelchair' }).click()
  await guest.page.getByRole('button', { name: 'Prayer room' }).click()
  await guest.page.getByLabel('High chairs').selectOption('1')
  await expect(guest.page.getByText('Prayer room: First floor, beside the lifts')).toBeVisible()
  await expectGoodPage(guest.page)
  await guest.page.getByRole('button', { name: 'Book my table' }).click()
  await guest.page.getByRole('link', { name: 'Change or cancel' }).click()
  await expect(guest.page.getByTestId('my-needs')).toContainText(
    'Step-free, room for a wheelchair, Prayer room, High chairs: 1',
  )
  await expectGoodPage(guest.page)

  // The next time on this phone, it is ticked already.
  await guest.page.goto(book)
  await expect(guest.page.getByRole('button', { name: 'Step-free, room for a wheelchair' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await guest.page.evaluate(() => localStorage.setItem('mf.lang', 'ar'))
  await guest.page.reload()
  await expect(guest.page.getByRole('button', { name: 'مدخل بلا درجات ومتسع لكرسي متحرك' })).toBeVisible()
  await expectGoodPage(guest.page)
  expect(guest.errors).toEqual([])
})

test('a guest’s spice level is remembered for the next dish and reaches the kitchen', async ({
  page,
  browser,
}) => {
  const { company, menu, tables, address } = await venue(page)
  const id = crypto.randomUUID()
  const option = (name: string, nameAr: string, isDefault = false) => ({
    id: crypto.randomUUID(),
    name,
    nameAr,
    priceFils: 0,
    isDefault,
    maxQty: 1,
    addsAllergens: [],
    removesAllergens: [],
    removesTag: null,
    calories: null,
  })
  await api(page.request, catalogApi.saveGroup, {
    branchId: company.branchId,
    params: { id },
    body: {
      kind: 'choice',
      name: 'How spicy?',
      nameAr: 'ما درجة الحدّة؟',
      min: 1,
      max: 1,
      options: [option('Mild', 'خفيف', true), option('Medium', 'متوسط'), option('Hot', 'حار')],
    },
  })
  for (const itemId of [menu.items.margherita, menu.items.latte]) {
    const detail = await api(page.request, catalogApi.getItem, {
      branchId: company.branchId,
      params: { id: itemId },
    })
    await api(page.request, catalogApi.updateItem, {
      branchId: company.branchId,
      params: { id: itemId },
      body: { ...detail, groupIds: [...detail.groupIds, id] } as never,
    })
  }
  // The owner says which question asks how hot.
  await page.goto('/menu/options')
  await page.getByRole('button', { name: /^How spicy/ }).click()
  await page.getByLabel('This asks how spicy').check()
  await expectGoodPage(page)
  await page.getByRole('button', { name: 'Save group' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)

  const guest = await phone(browser)
  const chip = (on: Page, name: string) => dialog(on).getByRole('button', { name, exact: true })
  await guest.page.goto(address(tables.T1))
  await dish(guest.page, 'Margherita').click()
  await expect(chip(guest.page, 'Mild')).toHaveAttribute('aria-pressed', 'true')
  await chip(guest.page, 'Hot').click()
  await dialog(guest.page).getByRole('button', { name: /^Add/ }).click()
  await dish(guest.page, 'Latte').click()
  await expect(chip(guest.page, 'Hot')).toHaveAttribute('aria-pressed', 'true')
  await expect(
    dialog(guest.page).getByText('Your usual heat is picked. Change it if you like.'),
  ).toBeVisible()
  await expectGoodPage(guest.page)
  await dialog(guest.page).getByRole('button', { name: 'Close' }).click()
  await guest.page.getByRole('button', { name: /^See your order/ }).click()
  await dialog(guest.page)
    .getByRole('button', { name: /^Send to the kitchen/ })
    .click()
  await expect(guest.page.getByText(/Order \d+ is with the kitchen/)).toBeVisible()
  await page.goto('/pos/kitchen')
  await expect(page.getByText(/Hot/).first()).toBeVisible()

  const arabic = await phone(browser, true)
  await arabic.page.addInitScript(() => localStorage.setItem('mf.guest.spice', '1'))
  await arabic.page.goto(address(tables.T2))
  await dish(arabic.page, 'مارغريتا').click()
  await expect(chip(arabic.page, 'متوسط')).toHaveAttribute('aria-pressed', 'true')
  await expectGoodPage(arabic.page)
  expect([...guest.errors, ...arabic.errors]).toEqual([])
})

test('portion truth: the owner says how much comes, and the guest reads it before ordering', async ({
  page,
  browser,
}) => {
  const { menu, tables, address } = await venue(page)
  await page.goto(`/menu/items/${menu.items.margherita}`)
  await page.getByText('Food information', { exact: true }).click()
  await page.getByLabel('Weight of one portion (g)').fill('420')
  await page.getByLabel('Number of pieces').fill('8')
  await page.getByLabel('For how many people').fill('2')
  await page.getByLabel(/^Photo for size/).setInputFiles({
    name: 'pizza.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    ),
  })
  await expectGoodPage(page)
  await page.getByRole('button', { name: 'Save item' }).click()
  await expect(page.getByText('Saved').first()).toBeVisible()

  const guest = await phone(browser)
  await guest.page.goto(address(tables.T1))
  await dish(guest.page, 'Margherita').click()
  await expect(dialog(guest.page).getByTestId('portion')).toHaveText('About 420 g · 8 pieces · for 2 people')
  await expect(dialog(guest.page).getByRole('img', { name: /eside a hand or a fork/ })).toBeVisible()
  await expectGoodPage(guest.page)
  const arabic = await phone(browser, true)
  await arabic.page.goto(address(tables.T2))
  await dish(arabic.page, 'مارغريتا').click()
  await expect(dialog(arabic.page).getByTestId('portion')).toContainText('تكفي شخصين')
  await expectGoodPage(arabic.page)
  expect([...guest.errors, ...arabic.errors]).toEqual([])
})

test('large letters stay on the phone, and the menu and a dish are read aloud', async ({ page, browser }) => {
  const { tables, address } = await venue(page)
  const guest = await phone(browser)
  // The test browser has no voice: what would be said is noted instead.
  await guest.page.addInitScript(() => {
    const said: string[] = []
    Object.assign(window, { said })
    speechSynthesis.speak = (u) => {
      said.push(`${u.lang}: ${u.text}`)
    }
  })
  const said = () => guest.page.evaluate(() => (window as unknown as { said: string[] }).said.join('\n'))
  await guest.page.goto(address(tables.T1))
  const size = () => guest.page.evaluate(() => getComputedStyle(document.documentElement).fontSize)
  await expect.poll(size).toBe('16px')
  await guest.page.getByRole('button', { name: 'Larger letters' }).click()
  await expect.poll(size).toBe('20.8px')
  await expectGoodPage(guest.page)
  // The smallest phone still there is, with large letters: nothing may stick out.
  await guest.page.setViewportSize({ width: 320, height: 568 })
  await expectGoodPage(guest.page)
  await guest.page.setViewportSize(PHONE)
  await guest.page.reload()
  await expect.poll(size).toBe('20.8px')

  await guest.page.getByRole('button', { name: 'Read the menu aloud' }).click()
  await expect.poll(said).toContain('en: Margherita. 45 dirhams. Contains: Gluten, Milk')
  await guest.page.getByRole('button', { name: 'Stop reading' }).click()
  await dish(guest.page, 'Latte').click()
  await dialog(guest.page).getByRole('button', { name: 'Read aloud' }).click()
  await expect.poll(said).toContain('en: Latte. 20 dirhams. Contains: Milk')
  await expectGoodPage(guest.page)
  await dialog(guest.page).getByRole('button', { name: 'Close' }).click()

  await guest.page.getByRole('button', { name: 'العربية' }).click()
  await guest.page.getByRole('button', { name: 'اقرأ القائمة بصوت عالٍ' }).click()
  await expect.poll(said).toContain('ar: مارغريتا. 45 درهم')
  await expectGoodPage(guest.page)
  expect(guest.errors).toEqual([])
})

test('a tourist sees a guide price in their own currency, with where the rate is from', async ({
  page,
  browser,
}) => {
  const { tables, address } = await venue(page)
  await page.goto('/settings/guest-ordering')
  await page.getByLabel('Show tourists a guide price in their own currency').check()
  await page.getByLabel('Where the rates are from').fill('Central Bank list')
  await page.getByLabel('Date of the rates').fill(new Date().toISOString().slice(0, 10))
  await page.getByLabel('Dirhams for 1 EUR').fill('4.00')
  await expectGoodPage(page)
  await page.getByRole('button', { name: 'Save' }).first().click()
  await expect(page.getByText('Saved').first()).toBeVisible()

  const guest = await phone(browser)
  await guest.page.goto(address(tables.T1))
  await guest.page.getByLabel('Show prices also in').selectOption('EUR')
  await expect(guest.page.getByTestId('guide-note')).toContainText(/Central Bank list/)
  await expect(dish(guest.page, 'Margherita')).toContainText(/≈\s€11\.25/)
  await expectGoodPage(guest.page)
  await dish(guest.page, 'Margherita').click()
  await expect(dialog(guest.page).getByTestId('guide-amount')).toContainText(/€11\.25/)
  // The button, and so the bill, stays in dirhams.
  await expect(dialog(guest.page).getByRole('button', { name: /^Add/ })).toHaveText(/AED\s45\.00/)
  await expectGoodPage(guest.page)

  const arabic = await phone(browser, true)
  await arabic.page.goto(address(tables.T2))
  await arabic.page.getByLabel('اعرض الأسعار أيضاً بعملة').selectOption('USD')
  await expect(arabic.page.getByTestId('guide-note')).toContainText('للاسترشاد فقط')
  await expectGoodPage(arabic.page)
  expect([...guest.errors, ...arabic.errors]).toEqual([])
})

test('something left behind is written down with a photo, and who sat there is asked', async ({
  page,
  browser,
}) => {
  const { tables, address } = await venue(page)
  // A guest orders at the table, so that there is somebody to ask.
  const guest = await phone(browser)
  await guest.page.goto(address(tables.T1))
  await dish(guest.page, 'Latte').click()
  await dialog(guest.page).getByRole('button', { name: /^Add/ }).click()
  await guest.page.getByRole('button', { name: /^See your order/ }).click()
  await dialog(guest.page)
    .getByRole('button', { name: /^Send to the kitchen/ })
    .click()
  await expect(guest.page.getByText(/Order \d+ is with the kitchen/)).toBeVisible()

  await page.goto('/lost')
  await expect(page.getByText('Nothing is being kept')).toBeVisible()
  await expectGoodPage(page)
  await page.getByRole('button', { name: 'Found something' }).click()
  await page.getByLabel('What is it?').fill('Black wallet')
  await page.getByLabel('Which table?').selectOption({ label: 'T1' })
  await page.locator('input[type=file]').setInputFiles({
    name: 'wallet.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    ),
  })
  await expect(page.getByRole('img', { name: 'Photo taken' })).toBeVisible()
  await expectGoodPage(page)
  await page.getByRole('button', { name: 'Write it down' }).click()
  await expect(page.getByRole('img', { name: 'Black wallet' })).toBeVisible()
  await page.getByRole('button', { name: 'Who sat there?' }).click()
  await expect(page.getByText('No number is known.')).toBeVisible()
  await page.setViewportSize(PHONE)
  await expectGoodPage(page)
  await page.getByLabel('To whom, or what was done').fill('To the guest')
  await page.getByRole('button', { name: 'Given back' }).click()
  await expect(page.getByText('Nothing is being kept')).toBeVisible()
  await page.getByRole('tab', { name: 'Gone' }).click()
  await expect(page.getByText(/Given back · To the guest/)).toBeVisible()

  await useArabic(page)
  await page.reload()
  await expect(page.getByRole('button', { name: 'وجدت غرضاً' })).toBeVisible()
  await expectGoodPage(page)
})
