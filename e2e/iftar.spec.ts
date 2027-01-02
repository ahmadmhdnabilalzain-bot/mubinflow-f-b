import { BookingRules, paymentsApi, reservationsApi } from '@mubinflow/contracts'
import { localDate, localTime } from '@mubinflow/core'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

// Maghrib is typed in for 36 minutes from now, with half an hour to carry: the kitchen gets the food at once.

test('a guest orders for Maghrib, the kitchen counts down and a waiter puts it on the table', async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000)
  const company = await signUp(page)
  const { branchId } = company
  await stockVenue(company)
  await api(page.request, paymentsApi.saveGateway, { body: { provider: 'test' } })
  await api(page.request, reservationsApi.saveRules, {
    body: BookingRules.parse({ online: true, orderAhead: true }),
    branchId,
  })
  const maghrib = new Date(Math.ceil((Date.now() + 36 * 60_000) / 60_000) * 60_000)
  const date = localDate(maghrib)
  const time = localTime(maghrib)

  // The owner switches it on and types the official time.
  await page.goto('/settings/order-rules')
  await page.getByRole('switch', { name: /as the fast is broken/ }).click()
  await page.getByLabel('Minutes to carry the food out').fill('30')
  await page.getByRole('button', { name: 'Official times' }).click()
  await page.getByLabel(`Official Maghrib on ${date}`).fill(time)
  await page.getByRole('button', { name: 'Apply to iftar' }).click()
  await expect(page.getByText('Saved').first()).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: 'Official times' }).click()
  await expect(page.getByLabel(`Official Maghrib on ${date}`)).toHaveValue(time)
  await expectGoodPage(page)

  const booked = await api(page.request, reservationsApi.book, {
    body: { date, time, partySize: 2, name: 'Salem', phone: '0501230000' },
    branchId,
  })
  const { url } = await api(page.request, reservationsApi.guestLink, { params: { id: booked.id }, branchId })
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const guest = await phone.newPage()
  await guest.goto(new URL(url).pathname)
  await guest.getByRole('button', { name: 'Order food and drinks' }).click()
  await expect(guest.getByLabel('Have it ready at')).toContainText('(iftar)')
  await guest.locator('[data-dish="Margherita"]').getByRole('button', { name: 'One more Margherita' }).click()
  await guest.locator('[data-dish="Margherita"]').getByRole('button', { name: 'Regular' }).click()
  await guest.getByRole('checkbox', { name: /I have read this and agree/ }).check()
  await expectGoodPage(guest)
  await guest.getByRole('button', { name: /^Pay AED/ }).click()
  await guest.getByRole('button', { name: /^Pay/ }).click()
  await expect(guest.getByTestId('ahead-paid')).toBeVisible()
  await phone.close()

  await page.goto('/pos/kitchen')
  await expect(page.getByTestId('iftar-countdown')).toBeVisible()
  await expect(page.getByText(/On the table at Maghrib/)).toBeVisible()
  await page.getByTestId('iftar-countdown').click()
  await expect(page.getByRole('dialog').getByRole('listitem', { name: /T/ })).toContainText('Margherita')
  await page.keyboard.press('Escape')
  await expectGoodPage(page)
  const ticket = page.getByRole('article')
  await ticket.getByRole('button', { name: 'Start' }).click()
  await ticket.getByRole('button', { name: 'Ready' }).click()

  await page.goto('/pos')
  await page.getByRole('link', { name: /Maghrib/ }).click()
  await expectGoodPage(page)
  await page.getByRole('button', { name: 'On the table' }).click()
  await expect(page.getByText('On the table', { exact: true })).toBeVisible()

  await useArabic(page)
  await page.goto('/pos/iftar')
  await expect(page.getByText(/المغرب/).first()).toBeVisible()
  await expectGoodPage(page)
})
