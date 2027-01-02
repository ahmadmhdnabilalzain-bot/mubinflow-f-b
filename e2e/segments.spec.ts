import { hotelApi, identityApi, orderingApi, type VenueType } from '@mubinflow/contracts'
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
