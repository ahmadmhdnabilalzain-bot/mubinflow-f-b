import {
  BookingRules,
  floorApi,
  hotelApi,
  identityApi,
  paymentsApi,
  reservationsApi,
} from '@mubinflow/contracts'
import type { Page } from '@playwright/test'
import { pickDay } from './support/booking.ts'
import { api, expect, signUp, test } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

/**
 * On a slow line the choices of the day before stay on the screen for a moment. A tap in that moment must not be
 * taken for the day now asked for.
 */

const dayFrom = (days: number) =>
  new Date(Date.now() + (days * 24 - 1) * 3_600_000).toISOString().slice(0, 10)

/** Holds every answer to this question back by a second. */
const slow = (page: Page, url: string) =>
  page.route(url, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1_000))
    await route.continue()
  })

async function bookingVenue(page: Page) {
  const owner = await signUp(page)
  await api(page.request, floorApi.quickSetup, {
    body: { areas: [{ name: 'Hall', count: 4, seats: 4 }] },
    branchId: owner.branchId,
  })
  await api(page.request, reservationsApi.saveRules, {
    body: BookingRules.parse({ online: true, closedDates: [dayFrom(3)] }),
    branchId: owner.branchId,
  })
  return owner
}

test('a guest cannot tap a time of the day before, and loses one the new day does not have', async ({
  page,
}) => {
  const { branchId } = await bookingVenue(page)
  await page.goto(`/book/${branchId}`)
  await pickDay(page, dayFrom(1))
  const eight = page.getByRole('button', { name: '20:00', exact: true })
  await expect(eight).toBeVisible()
  await slow(page, '**/reservations/**date=**')

  // The old day's button is still there for a second. A tap on it counts for nothing.
  await pickDay(page, dayFrom(2))
  await eight.click({ force: true })
  await expect(page.locator('fieldset[aria-busy="false"]')).toBeVisible()
  await expect(eight).toHaveAttribute('aria-pressed', 'false')

  // A time already chosen goes when the day asked for has none.
  await eight.click()
  await expect(eight).toHaveAttribute('aria-pressed', 'true')
  // A day that takes no bookings cannot be tapped. Another day forgets the time chosen.
  await expect(page.locator(`button[data-date="${dayFrom(3)}"]`)).toBeDisabled()
  await pickDay(page, dayFrom(4))
  await expect(page.locator('fieldset[aria-busy="false"]')).toBeVisible()
  await expect(eight).toHaveAttribute('aria-pressed', 'false')
  await pickDay(page, dayFrom(1))
  await expect(page.locator('fieldset[aria-busy="false"]')).toBeVisible()
  await expect(eight).toHaveAttribute('aria-pressed', 'false')
})

test('a host cannot tap a time of the day before in a new booking', async ({ page }) => {
  await bookingVenue(page)
  await page.goto('/host')
  await page.getByRole('button', { name: 'New booking' }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Date').fill(dayFrom(1))
  const eight = dialog.getByRole('button', { name: '20:00', exact: true })
  await expect(eight).toBeVisible()
  await slow(page, '**/reservations/availability?**')
  await dialog.getByLabel('Date').fill(dayFrom(2))
  await eight.click({ force: true })
  await expect(dialog.locator('[aria-busy="false"]')).toBeVisible()
  await expect(eight).toHaveAttribute('aria-pressed', 'false')
})

test('a place on the beach chosen for one day is not sent for the next', async ({ page, browser }) => {
  const company = await signUp(page, { venueTypes: ['beach_club'] })
  const { menu } = await stockVenue(company)
  await api(page.request, identityApi.updateCompany, {
    body: { name: 'Palm Kitchen', legalName: 'Palm Kitchen LLC', trn: '100000000000003', language: 'en' },
  })
  await api(page.request, paymentsApi.saveGateway, { body: { provider: 'test' }, branchId: company.branchId })
  await api(page.request, hotelApi.saveBeachPage, {
    body: { online: true, passItemIds: [menu.items.latte] },
    branchId: company.branchId,
  })
  const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  await phone.goto(`/beach-book/${company.branchId}`)
  const pass = phone.getByRole('button', { name: /^Latte/ })
  await expect(pass).toBeVisible()
  await slow(phone, '**/public/segments/beach/**')
  await phone.getByLabel(/^Day/).fill(dayFrom(2))
  await pass.click({ force: true })
  await expect(phone.locator('ul[aria-busy="false"]')).toBeVisible()
  await expect(pass).toHaveAttribute('aria-pressed', 'false')
  await expect(phone.getByRole('button', { name: 'Pay and book' })).toHaveCount(0)
})
