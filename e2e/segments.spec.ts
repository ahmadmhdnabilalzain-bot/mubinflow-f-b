import { hotelApi, identityApi, orderingApi, paymentsApi, type VenueType } from '@mubinflow/contracts'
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
  await page.goto('/hotel')
  await page.getByLabel('Hotel system', { exact: true }).selectOption('test')
  await button(page, 'Add package').click()
  await page.getByLabel('Code').fill('BB')
  await page.getByLabel('Name in English').fill('Breakfast')
  await page.getByLabel('Covered per person per day').fill('20')
  await button(page, 'Save').click()
  await expect(page.getByText('Breakfast')).toBeVisible()

  const checkId = await bill(page, company.branchId, menu.items.margherita)
  await page.goto(`/pos/pay/${checkId}`)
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
  await button(page, 'Save').click()
  await expect(page.getByRole('heading', { name: 'Wedding' })).toBeVisible()

  await button(page, 'Make quotation').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Description').fill('Buffet dinner')
  await dialog.getByLabel('Price per person').fill('120')
  await expect(dialog.getByText('Total AED\u00a09,600.00')).toBeVisible()
  await button(page, 'Save quotation').click()
  await button(page, 'Client accepted').click()
  await button(page, 'Take money').click()
  await expect(page.getByLabel('Amount', { exact: true })).toHaveValue('4800.00')
  await button(page, 'Take AED\u00a04,800.00 and issue invoice').click()
  await expect(page.getByText('Invoiced AED\u00a04,800.00 · still to pay AED\u00a04,800.00')).toBeVisible()
  await button(page, 'Fill from quotation').click()
  await expect(page.getByText('80 × Buffet dinner')).toBeVisible()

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
