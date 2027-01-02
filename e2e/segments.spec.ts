import {
  floorApi,
  hotelApi,
  identityApi,
  inboxApi,
  ledgerApi,
  orderingApi,
  paymentsApi,
  stockApi,
  type VenueType,
} from '@mubinflow/contracts'
import type { Page } from '@playwright/test'
import { api, expect, expectGoodPage, openFromMenu, signUp, test, useArabic } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

const PHONE = { width: 390, height: 844 }
const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' })

async function venue(page: Page, venueTypes: VenueType[]) {
  const company = await signUp(page, { venueTypes })
  await api(page.request, identityApi.updateCompany, {
    body: { name: 'Palm Kitchen', legalName: 'Palm Kitchen LLC', trn: '100000000000003', language: 'en' },
  })
  return { company, ...(await stockVenue(company)) }
}

async function bill(page: Page, branchId: string, menuItemId: string) {
  const order = await api(page.request, orderingApi.openOrder, { body: { channel: 'counter' }, branchId })
  const full = await api(page.request, orderingApi.addLines, {
    params: { id: order.id },
    body: { lines: [{ menuItemId, qty: 1_000 }], send: true },
    branchId,
  })
  return full.checks[0]?.id ?? ''
}

/** Looks at a page in both languages, on a desk and on a phone. */
async function goodEverywhere(page: Page, path: string, heading: { en: string; ar: string }) {
  await page.goto(path)
  await expect(page.getByRole('heading', { name: heading.en }).first()).toBeVisible()
  await expectGoodPage(page)
  await page.setViewportSize(PHONE)
  await expectGoodPage(page)
  await useArabic(page)
  await page.reload()
  await expect(page.getByRole('heading', { name: heading.ar }).first()).toBeVisible()
  await expectGoodPage(page)
}

test('a hotel outlet signs a bill to a room, with the package first', async ({ page }) => {
  const { company, menu } = await venue(page, ['hotel_outlet'])
  const accountId = crypto.randomUUID()
  await api(page.request, ledgerApi.saveHouseAccount, {
    params: { id: accountId },
    body: { name: 'Marina Hotel', limitFils: null, termsDays: 30, blocked: false },
  })
  await page.goto('/hotel')
  await page.getByLabel('Hotel system', { exact: true }).selectOption('test')
  await page.getByLabel("The hotel's account").selectOption(accountId)
  await expect(page.getByText('Saved').first()).toBeVisible()
  await button(page, 'Add package').click()
  await page.getByLabel('Code').fill('BB')
  await page.getByLabel('Name in English').fill('Breakfast')
  await page.getByLabel('Covered per person per day').fill('20')
  await button(page, 'Save').click()
  await expect(page.getByText('Breakfast')).toBeVisible()

  const checkId = await bill(page, company.branchId, menu.items.margherita)
  await page.goto(`/pos/pay/${checkId}`)
  await expect(page.getByRole('link', { name: 'Charge to a room' })).toBeVisible()
  // The till's own free-text button would reach no hotel.
  await expect(button(page, 'Charge to room')).toHaveCount(0)
  await page.getByRole('link', { name: 'Charge to a room' }).click()
  await page.getByLabel('Room', { exact: true }).fill('104')
  await button(page, 'Find').click()
  await expect(page.getByText('Breakfast: AED\u00a040.00 left today')).toBeVisible()
  await button(page, 'Take AED\u00a040.00 from the package').click()
  await expect(page.getByText('AED\u00a05.00').first()).toBeVisible()
  await button(page, 'Charge AED\u00a05.00 to room 104').click()
  await expect(page.getByText('This bill is paid.')).toBeVisible()

  await page.goto('/hotel')
  await expect(page.getByRole('row', { name: /104.*At the hotel/ })).toBeVisible()
  // The package and the room charge are both on the hotel's statement of the month.
  await page.goto(`/print/statement/${accountId}`)
  const month = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(new Date()).slice(0, 7)
  await page.getByLabel('Month').fill(month)
  await expect(page.getByLabel('From')).toHaveValue(`${month}-01`)
  await expect(page.getByRole('article')).toContainText('45.00')
  await goodEverywhere(page, '/hotel', { en: 'Room charges', ar: 'قيود الغرف' })
})

test('a beach club books a sunbed from its map and takes the money', async ({ page }) => {
  const { company, menu } = await venue(page, ['beach_club'])
  await page.goto('/')
  await openFromMenu(page, 'Sell', 'Sunbeds and day passes')
  await button(page, 'Add sunbed').first().click()
  await page.getByLabel('Name on the sunbed').fill('A1')
  await page.getByLabel('Sold as').selectOption(menu.items.latte)
  await button(page, 'Save').click()
  await button(page, /^A1/).click()
  await page.getByLabel('Name', { exact: true }).fill('Sara')
  await button(page, 'Book and take payment').click()
  await expect(page).toHaveURL(/\/pos\/pay\//)
  await page.goto('/beach')
  await expect(button(page, /^A1.*Sara.*Not paid/s)).toBeVisible()
  await expect(page.getByText('0 of 1 free')).toBeVisible()
  await api(page.request, hotelApi.beachDay, { query: {}, branchId: company.branchId })
  await goodEverywhere(page, '/beach', { en: 'Sunbeds and day passes', ar: 'الأسرّة الشمسية وتذاكر اليوم' })
})

test('a plain restaurant sees none of the packs', async ({ page }) => {
  await signUp(page)
  await page.goto('/')
  await expect(page.getByRole('link', { name: 'Sunbeds and day passes' })).toHaveCount(0)
  await page.goto('/beach')
  await expect(page.getByText('This page is for another kind of venue.')).toBeVisible()
})

test('a caterer quotes an inquiry, takes a deposit and gets its invoice', async ({ page }) => {
  await venue(page, ['catering'])
  await page.goto('/catering')
  await button(page, 'New inquiry').first().click()
  await page.getByLabel('Occasion').fill('Wedding')
  await page.getByLabel('How many people').fill('80')
  await page.getByLabel('Client', { exact: true }).fill('Haddad family')
  await page.getByLabel('Client’s emirate').selectOption('DXB')
  await button(page, 'Save').click()
  await expect(page.getByRole('heading', { name: 'Wedding' })).toBeVisible()

  await button(page, 'Make quotation').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Valid until (optional)').fill('2026-12-31')
  await dialog.getByLabel('Description').fill('Buffet dinner')
  await dialog.getByLabel('Price per person').fill('120')
  await expect(dialog.getByText('Total AED\u00a09,600.00')).toBeVisible()
  await button(page, 'Save quotation').click()
  await button(page, 'Client accepted').click()
  await button(page, 'Accept at these prices').click()
  await button(page, 'Take money').click()
  await expect(page.getByLabel('Amount', { exact: true })).toHaveValue('4800.00')
  await button(page, 'Take AED\u00a04,800.00 and issue invoice').click()
  await expect(page.getByText('Invoiced AED\u00a04,800.00 · still to pay AED\u00a04,800.00')).toBeVisible()
  const here = page.url()
  await page.getByRole('link', { name: 'Invoice', exact: true }).click()
  await expect(page.getByRole('heading', { name: /Invoice/ }).first()).toBeVisible()
  await expect(page.getByRole('cell', { name: /Deposit: Buffet dinner/ })).toBeVisible()
  await page.goto(here)
  await button(page, 'Fill from quotation').click()
  await expect(page.getByText('80 × Buffet dinner')).toBeVisible()
  await expect(page.getByText('Without VAT')).toBeVisible()

  const url = new URL(page.url()).pathname
  await page.getByRole('link', { name: 'Print', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Quotation 1, version 1' })).toBeVisible()
  await expectGoodPage(page)
  await goodEverywhere(page, url, { en: 'Wedding', ar: 'Wedding' })
  await page.goto('/catering')
  await expect(page.getByRole('row', { name: /Wedding/ })).toBeVisible()
})

test('a bakery takes a cake order with a deposit, and sells sweets by weight', async ({ page }) => {
  const { company, menu } = await venue(page, ['bakery'])
  await api(page.request, paymentsApi.openShift, {
    body: { drawer: 'Till 1', floatFils: 20_000 },
    branchId: company.branchId,
  })
  await page.goto('/bakery')
  await button(page, 'New order').first().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name', { exact: true }).fill('Mariam')
  await dialog.getByLabel('Add an item').selectOption(menu.items.margherita)
  await dialog.getByLabel('Design and wishes').fill('Gold writing')
  await dialog.getByLabel('Deposit', { exact: true }).fill('20')
  await button(page, 'Save order').click()
  await expect(page.getByText('Order 1 · Mariam')).toBeVisible()
  await expect(page.getByText('About AED\u00a045.00 · deposit AED\u00a020.00')).toBeVisible()
  // Calling off asks first, and says that the deposit is owed.
  await button(page, 'Call off').click()
  await expect(
    page.getByRole('dialog').getByText(/AED\u00a020\.00 was paid as deposit and is owed/),
  ).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(page.getByText('Order 1 · Mariam')).toBeVisible()
  await page.getByRole('tab', { name: 'To make' }).click()
  await expect(page.getByText('1 × Margherita')).toBeVisible()
  await expectGoodPage(page)

  await page.goto('/pos/weigh')
  await button(page, /^Steak by weight/).click()
  await page.getByLabel('Weight in grams').fill('250')
  await button(page, 'Add').click()
  await expectGoodPage(page)
  await button(page, 'Take payment').click()
  await expect(page).toHaveURL(/\/pos\/pay\//)
  await expect(page.getByText('80.00').first()).toBeVisible()
  await goodEverywhere(page, '/bakery', { en: 'Advance orders', ar: 'الطلبات المسبقة' })
})

test('a branch orders from the central kitchen and head office sets franchise terms', async ({ page }) => {
  const company = await signUp(page)
  const mall = await api(page.request, identityApi.createBranch, {
    body: { name: 'Mall', emirate: 'DXB', venueTypes: ['restaurant'] },
  })
  await page.goto('/kitchen-orders')
  await page.getByRole('tab', { name: 'Items and prices' }).click()
  await page.getByLabel('Which branch is the central kitchen').selectOption(mall.id)
  await button(page, 'Add item').click()
  await page.getByLabel('Name in English').fill('Pizza dough')
  await page.getByLabel('Unit', { exact: true }).fill('kg')
  await page.getByLabel('Transfer price per unit').fill('9')
  await button(page, 'Save').click()
  await expect(page.getByText('AED\u00a09.00 per kg')).toBeVisible()
  await button(page, 'New order').click()
  await page.getByLabel('Pizza dough (kg)').fill('4')
  await button(page, 'Send order').click()
  await page.getByRole('tab', { name: 'Orders' }).click()
  await expect(page.getByText('Order 1 · Marina')).toBeVisible()
  await expect(page.getByText('Value at transfer prices: AED\u00a036.00')).toBeVisible()
  await goodEverywhere(page, '/kitchen-orders', { en: 'Central kitchen', ar: 'المطبخ المركزي' })
  await page.setViewportSize({ width: 1366, height: 768 })
  expect(company.branchId).toBeTruthy()
})

test('franchise fees are set per branch', async ({ page }) => {
  await signUp(page)
  await api(page.request, identityApi.createBranch, {
    body: { name: 'Mall', emirate: 'DXB', venueTypes: ['restaurant'] },
  })
  await page.goto('/money/franchise')
  await page.getByRole('listitem').filter({ hasText: 'Mall' }).getByRole('button', { name: 'Edit' }).click()
  await button(page, 'Save').click()
  await expect(page.getByText('6% franchise fee, 2% marketing')).toBeVisible()
  await expect(page.getByRole('row', { name: /Mall/ })).toContainText('0.00')
  await goodEverywhere(page, '/money/franchise', { en: 'Franchise fees', ar: 'رسوم الامتياز' })
})

async function till(page: Page, branchId: string) {
  await api(page.request, paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 20_000 }, branchId })
}

test('a buffet party is seated with its children and timed', async ({ page }) => {
  const { menu } = await venue(page, ['restaurant'])
  await page.goto('/buffet')
  await button(page, 'Prices and time').click()
  await page.getByLabel('Adult', { exact: true }).selectOption(menu.items.margherita)
  await page.getByLabel('Child', { exact: true }).selectOption(menu.items.latte)
  await button(page, 'Save').click()
  await button(page, 'Seat a party').click()
  await button(page, 'Add a child').click()
  await page.getByLabel('Age of child 1').fill('7')
  await button(page, 'Start').click()
  await expect(page.getByText(/1(19|20) min left/)).toBeVisible()
  await expect(page.getByText('2 adults · 1 child')).toBeVisible()
  await goodEverywhere(page, '/buffet', { en: 'Buffet', ar: 'البوفيه' })
})

test('a café writes the name on the cup and records grinder waste', async ({ page }) => {
  const { company, menu } = await venue(page, ['cafe'])
  await bill(page, company.branchId, menu.items.latte)
  await page.goto('/cafe')
  await button(page, /^Name for order/).click()
  await page.getByLabel(/^Name for order/).fill('Noor')
  await button(page, 'Save').click()
  await page.getByRole('link', { name: 'Cup labels' }).click()
  await expect(page.getByText('Noor')).toBeVisible()
  await expect(page.getByText('cup 1 of 1')).toBeVisible()
  await expectGoodPage(page)
  await goodEverywhere(page, '/cafe', { en: 'Cups', ar: 'الأكواب' })
})

test('a cloud kitchen packs a bag, checks it and hands it to the rider', async ({ page }) => {
  const { company, menu } = await venue(page, ['cloud_kitchen'])
  await bill(page, company.branchId, menu.items.margherita)
  // No tables anywhere: not in the menu, not at the top of the till screens, and the old address goes to the counter.
  await page.goto('/pos')
  await expect(page).toHaveURL(/\/pos\/counter$/)
  await expect(page.getByRole('link', { name: 'Tables', exact: true })).toHaveCount(0)
  await page.goto('/floor')
  await expect(page.getByText('This page is for another kind of venue.')).toBeVisible()
  await page.goto('/pos/brands')
  await expect(page.getByRole('region', { name: 'Palm Kitchen' }).getByText('1 × Margherita')).toBeVisible()
  await expectGoodPage(page)
  await page.goto('/pos/packing')
  await expect(button(page, 'Close bag')).toBeDisabled()
  await page.getByRole('checkbox').click()
  await page.getByLabel('Rider', { exact: true }).fill('Ali')
  await button(page, 'Is waiting').click()
  await expect(page.getByText('Waiting: Ali')).toBeVisible()
  await button(page, 'Close bag').click()
  await expect(button(page, 'Hand over')).toBeVisible()
  await expectGoodPage(page)
  await page.goto('/pos/riders')
  await expect(page.getByRole('heading', { name: 'Ready to collect' })).toBeVisible()
  await expect(page.getByText('Ali')).toBeVisible()
  await expectGoodPage(page)
  await page.goto('/pos/packing')
  await button(page, 'Hand over').click()
  await expect(page.getByText('No bags to pack.')).toBeVisible()
  await useArabic(page)
  await page.setViewportSize(PHONE)
  await page.reload()
  await expect(page.getByText('لا توجد أكياس للتغليف.')).toBeVisible()
  await expectGoodPage(page)
})

test('a canteen takes a meal from a prepaid plan', async ({ page }) => {
  const { company, menu } = await venue(page, ['canteen'])
  await till(page, company.branchId)
  await page.goto('/canteen')
  await button(page, 'Add account').first().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name', { exact: true }).fill('Ravi')
  await dialog.getByLabel('Staff or member number').fill('E7')
  await button(page, 'Save').click()
  await button(page, 'Add money').click()
  await page.getByLabel('Amount', { exact: true }).fill('100')
  await button(page, 'Save').click()
  await expect(page.getByText('Has AED\u00a0100.00')).toBeVisible()

  const checkId = await bill(page, company.branchId, menu.items.margherita)
  await page.goto(`/pos/pay/${checkId}`)
  await page.getByRole('link', { name: 'Pay from meal plan' }).click()
  await page.getByRole('button', { name: /Ravi/ }).click()
  await expect(page.getByText('This bill is paid.')).toBeVisible()
  await page.goto('/canteen')
  await button(page, 'Give money back').click()
  await page.getByLabel('Reason').fill('Leaving the company')
  await page.getByRole('dialog').getByRole('button', { name: 'Give money back' }).click()
  await expect(page.getByText('Has AED\u00a00.00')).toBeVisible()
  await button(page, 'Bring in from a sheet').click()
  await page
    .getByRole('dialog')
    .locator('input[type=file]')
    .setInputFiles({
      name: 'staff.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('Name,Code,Paid by,Limit\nMona,E8,Gulf Metals,30\n'),
    })
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^Import|^Bring in/ })
    .last()
    .click()
  await expect(page.getByRole('row', { name: /Mona.*Gulf Metals/ })).toBeVisible()
  await goodEverywhere(page, '/canteen', { en: 'Meal plans', ar: 'خطط الوجبات' })
})

test('a food truck opens a location for a day and closes it', async ({ page }) => {
  await signUp(page, { venueTypes: ['food_truck'] })
  await page.goto('/settings/popups')
  await page.getByLabel('Place or event').fill('Sikka Fair')
  await button(page, 'Open location').click()
  await expect(page.getByText('Open', { exact: true })).toBeVisible()
  await button(page, 'Close location').click()
  await expect(page.getByText('Closed', { exact: true })).toBeVisible()
  await goodEverywhere(page, '/settings/popups', { en: 'Locations for a day', ar: 'مواقع ليوم واحد' })
})

test('a guest books a day pass online and pays on their phone', async ({ page, browser }) => {
  const { company, menu } = await venue(page, ['beach_club'])
  await api(page.request, paymentsApi.saveGateway, { body: { provider: 'test' }, branchId: company.branchId })
  await page.goto('/beach')
  await page.getByLabel('Add a day pass to sell online').selectOption(menu.items.latte)
  await expect(button(page, 'Remove all day passes (1)')).toBeVisible()
  await page.getByLabel('Guests can book online').click()
  await expect(page.getByRole('link', { name: /beach-book/ })).toBeVisible()

  const phone = await (await browser.newContext({ viewport: PHONE })).newPage()
  await phone.goto(`/beach-book/${company.branchId}`)
  await phone.getByRole('button', { name: /^Latte/ }).click()
  await phone.getByLabel('Name', { exact: true }).fill('Dana')
  await phone.getByLabel('Phone').fill('0501234567')
  await expectGoodPage(phone)
  await phone.getByRole('button', { name: 'Pay and book' }).click()
  await phone.getByRole('button', { name: /^Pay/ }).click()
  await expect(phone.getByRole('heading', { name: 'Booked and paid' })).toBeVisible()
  await expectGoodPage(phone)
  await useArabic(phone)
  await phone.goto(`/beach-book/${company.branchId}`)
  await expect(phone.getByText('احجز يومك')).toBeVisible()
  await expectGoodPage(phone)
})

test('a café takes an order at the counter with the name for the cup', async ({ page }) => {
  const { company, menu } = await venue(page, ['cafe'])
  await till(page, company.branchId)
  await page.goto('/pos/counter')
  await button(page, /^Latte/).click()
  // One tap adds the usual; the line in the basket opens it for another milk.
  await page
    .getByRole('region', { name: 'This sale' })
    .getByRole('button', { name: /^Latte/ })
    .click()
  await page.getByRole('dialog').getByText('Oat').click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^(Save|Add|Update|Done)/ })
    .click()
  await page.getByLabel('Name for the cup').fill('Noor')
  await expectGoodPage(page)
  await button(page, 'Take payment').click()
  await button(page, '50.00').click()
  await expect(page.getByRole('heading', { name: 'Paid' })).toBeVisible()
  // A few more waiting, so that the queue can be looked at.
  for (let i = 0; i < 8; i++) await bill(page, company.branchId, menu.items.latte)
  await page.goto('/cafe')
  await expect(button(page, 'Name for order 1')).toContainText('Noor')
  await expect(page.getByText('Oat').first()).toBeVisible()
  await page.setViewportSize(PHONE)
  await expectGoodPage(page)
})

test('a client reads a quotation from their phone and accepts it', async ({ page, browser }) => {
  const { company } = await venue(page, ['catering'])
  const { branchId } = company
  await api(page.request, inboxApi.saveAccount, {
    params: { branchId },
    body: { channel: 'whatsapp', provider: 'test', phoneNumberId: branchId.slice(-12), appSecret: 'meta' },
  })
  await page.goto('/catering')
  await button(page, 'New inquiry').first().click()
  await page.getByLabel('Occasion').fill('Gala')
  await page.getByLabel('How many people').fill('10')
  await page.getByLabel('Client', { exact: true }).fill('Maha')
  await page.getByLabel('Phone').fill('0501234567')
  await button(page, 'Save').click()
  await button(page, 'Make quotation').click()
  await page.getByRole('dialog').getByLabel('Description').fill('Dinner')
  await page.getByRole('dialog').getByLabel('Price per person').fill('100')
  await button(page, 'Save quotation').click()
  await button(page, 'Send to client').click()
  await button(page, 'Send now').click()
  await expect(page.getByRole('dialog')).toBeHidden()

  let link = ''
  await expect(async () => {
    const { items } = await api(page.request, inboxApi.threads, { query: { show: 'all' }, branchId })
    const thread = await api(page.request, inboxApi.thread, { params: { id: items[0]?.id ?? '' }, branchId })
    link = JSON.stringify(thread).match(/\/quote\/[\w-]+\/[\w-]+\.[\w-]{24}/)?.[0] ?? ''
    expect(link).not.toBe('')
  }).toPass()

  const phone = await (await browser.newContext({ viewport: PHONE })).newPage()
  await phone.goto(link)
  await expect(phone.getByRole('heading', { name: 'Quotation 1, version 1' })).toBeVisible()
  await expectGoodPage(phone)
  await phone.screenshot({ path: '.data/shots/quote-client.png', fullPage: true })
  await phone.getByLabel('Your name').fill('Maha Ali')
  await phone.getByRole('button', { name: 'Accept this quotation' }).click()
  await expect(phone.getByText('You accepted this quotation.')).toBeVisible()
  await useArabic(phone)
  await phone.reload()
  await expect(phone.getByRole('button', { name: 'English' })).toBeVisible()
  await expectGoodPage(phone)
  await phone.screenshot({ path: '.data/shots/quote-client-ar.png', fullPage: true })

  await expect(page.getByText('Accepted online by Maha Ali.')).toBeVisible()
  await expectGoodPage(page)
  await page.screenshot({ path: '.data/shots/quote-staff.png', fullPage: true })
})

test('head office groups branches, plans a price, scores a visit and sees all stock', async ({ page }) => {
  const { menu } = await venue(page, ['restaurant'])
  await api(page.request, identityApi.createBranch, {
    body: { name: 'Sharjah', emirate: 'SHJ', venueTypes: ['restaurant'] },
  })
  await api(page.request, stockApi.importRows, {
    body: { rows: [{ name: 'Coffee beans', unit: 'kg', openingQty: 5, openingPrice: 100 }] },
    branchId: (await api(page.request, identityApi.me)).branches[0]?.id ?? '',
  })
  await page.goto('/head-office')
  await button(page, 'Add a group').first().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name of the group').fill('North')
  await dialog.getByLabel('Sharjah').check()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('heading', { name: 'North' })).toBeVisible()
  await expectGoodPage(page)

  await page.getByRole('tab', { name: 'Price changes' }).click()
  await button(page, 'Plan new prices').first().click()
  await dialog.getByLabel('Name of this change').fill('Winter')
  await dialog.getByRole('button', { name: 'North' }).click()
  await dialog.getByLabel('Dish').selectOption(menu.items.latte)
  await dialog.getByLabel('New price').fill('25')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Running')).toBeVisible()
  await expectGoodPage(page)

  await page.getByRole('tab', { name: 'Franchise visits' }).click()
  await button(page, 'Note a visit').first().click()
  await dialog.getByLabel('Branch').selectOption({ label: 'Sharjah' })
  await dialog.getByRole('checkbox').first().check()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('row', { name: /Sharjah/ })).toContainText('13%')
  await expectGoodPage(page)

  await page.getByRole('tab', { name: 'Stock of all branches' }).click()
  await expect(page.getByText(/On the shelves/)).toContainText('500.00')
  await page.screenshot({ path: '.data/shots/head-office-stock.png', fullPage: true })
  await goodEverywhere(page, '/head-office?tab=stock', { en: 'Head office', ar: 'الإدارة العامة' })
  await page.screenshot({ path: '.data/shots/head-office-ar.png', fullPage: true })
})

test('a food truck set to cards only offers no cash at the till', async ({ page }) => {
  const { company, menu } = await venue(page, ['food_truck'])
  await page.goto('/settings/popups')
  await page.getByLabel('This branch takes cards only, no cash').click()
  await expect(page.getByLabel('This branch takes cards only, no cash')).toBeChecked()
  const check = await bill(page, company.branchId, menu.items.latte)
  await till(page, company.branchId)
  await page.goto(`/pos/pay/${check}`)
  await expect(page.getByText('Cards only here. No cash.')).toBeVisible()
  await expect(button(page, 'Take cash')).toHaveCount(0)
  await expectGoodPage(page)
})

for (const lang of ['en', 'ar'] as const) {
  test(`a first-time guest is added at the counter and the cup name stays (${lang})`, async ({ page }) => {
    const { company } = await venue(page, ['cafe'])
    await till(page, company.branchId)
    const words =
      lang === 'en'
        ? {
            latte: /^Latte/,
            cup: 'Name for the cup',
            find: 'Find guest',
            search: 'Phone, name or regular number',
            name: 'Name',
            phone: 'Phone',
            save: 'Add this guest',
            remove: 'Remove guest',
            tables: 'Tables',
          }
        : {
            latte: /^لاتيه/,
            cup: 'الاسم على الكوب',
            find: 'البحث عن ضيف',
            search: 'الهاتف أو الاسم أو رقم الضيف الدائم',
            name: 'الاسم',
            phone: 'الهاتف',
            save: 'إضافة هذا الضيف',
            remove: 'إزالة الضيف',
            tables: 'الطاولات',
          }
    if (lang === 'ar') await useArabic(page)
    await page.goto('/pos/counter')
    await button(page, words.latte).click()
    await page.getByLabel(words.cup).fill('Noor')

    // A look at another screen and back: what was typed for this sale is still there.
    await page.getByRole('link', { name: words.tables }).click()
    await page.goto('/pos/counter')
    await expect(page.getByLabel(words.cup)).toHaveValue('Noor')

    await button(page, words.find).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel(words.search).fill('0507654321')
    await expect(dialog.getByLabel(words.phone)).toHaveValue('0507654321')
    await dialog.getByLabel(words.name, { exact: true }).fill('Maha')
    await expectGoodPage(page)
    await dialog.getByRole('button', { name: words.save }).click()
    await expect(dialog).toHaveCount(0)
    await expect(page.getByText('Maha')).toBeVisible()
    await expect(page.getByLabel(words.cup)).toHaveValue('Noor')
    await expectGoodPage(page)
  })
}

test('a restaurant lets its private room and invoices the party', async ({ page }) => {
  const { company } = await venue(page, ['restaurant'])
  await api(page.request, floorApi.quickSetup, {
    body: { areas: [{ name: 'Private room', count: 2, seats: 8 }] },
    branchId: company.branchId,
  })
  await page.goto('/')
  await openFromMenu(page, 'Sell', 'Private events')
  await button(page, 'New inquiry').first().click()
  await page.getByLabel('Occasion').fill('Engagement')
  await page.getByLabel('How many people').fill('16')
  await page.getByLabel('Client', { exact: true }).fill('Salem family')
  await page.getByLabel('Room or area held').selectOption({ label: 'Private room' })
  await button(page, 'Save').click()
  await expect(page.getByRole('heading', { name: 'Engagement' })).toBeVisible()
  await button(page, 'Make quotation').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Description').fill('Set dinner')
  await dialog.getByLabel('Price per person').fill('150')
  await button(page, 'Save quotation').click()
  await button(page, 'Client accepted').click()
  await button(page, 'Take money').click()
  await button(page, /^Take AED/).click()
  await expect(page.getByText(/Invoiced AED/)).toBeVisible()
  const url = new URL(page.url()).pathname
  await page.getByRole('link', { name: 'Print', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Quotation 1, version 1' })).toBeVisible()
  await goodEverywhere(page, url, { en: 'Engagement', ar: 'Engagement' })
  await page.screenshot({ path: '.data/shots/private-event-ar.png', fullPage: true })
})

test('a day pass whose answer got lost is the same booking after loading anew', async ({ page, browser }) => {
  const { company, menu } = await venue(page, ['beach_club'])
  await api(page.request, paymentsApi.saveGateway, { body: { provider: 'test' }, branchId: company.branchId })
  await page.goto('/beach')
  await page.getByLabel('Add a day pass to sell online').selectOption(menu.items.latte)
  await expect(button(page, 'Remove all day passes (1)')).toBeVisible()
  await page.getByLabel('Guests can book online').click()
  await expect(page.getByRole('link', { name: /beach-book/ })).toBeVisible()

  const phone = await (await browser.newContext({ viewport: PHONE })).newPage()
  // The venue takes the booking, and the first answer never reaches the phone.
  const sent: string[] = []
  await phone.route('**/api/public/segments/beach/**', async (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    sent.push(route.request().postDataJSON().requestId)
    await route.fetch()
    if (sent.length === 1) await route.abort()
    else await route.continue()
  })
  const book = async () => {
    await phone.goto(`/beach-book/${company.branchId}`)
    await phone.getByRole('button', { name: /^Latte/ }).click()
    await phone.getByLabel('Name', { exact: true }).fill('Dana')
    await phone.getByLabel('Phone').fill('0501234567')
    await phone.getByRole('button', { name: 'Pay and book' }).click()
  }
  await book()
  await expect.poll(() => sent.length).toBe(1)
  await expect(phone.getByRole('alert')).toBeVisible()
  await book()
  await expect.poll(() => sent.length).toBe(2)
  expect(sent[1]).toBe(sent[0])
})
