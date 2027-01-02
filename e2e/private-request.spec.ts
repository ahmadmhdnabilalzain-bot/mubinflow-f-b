import { BookingRules, floorApi, reservationsApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test } from './support/fixtures.ts'

test('a guest asks for a private event from the booking page and it reaches the events team', async ({
  page,
  browser,
}) => {
  const { branchId } = await signUp(page)
  await api(page.request, floorApi.quickSetup, {
    body: { areas: [{ name: 'Terrace', nameAr: 'التراس', count: 2, seats: 4 }] },
    branchId,
  })
  await api(page.request, reservationsApi.saveRules, { body: BookingRules.parse({ online: true }), branchId })
  await page.goto('/private-events')
  await page.getByText('Guests can ask for a private event online').click()
  await expect(page.getByTestId('request-url')).toContainText(`/events/${branchId}`)
  await expectGoodPage(page)

  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    timezoneId: 'Asia/Dubai',
  })
  const guest = await context.newPage()
  await guest.goto(`/book/${branchId}`)
  await guest.getByRole('link', { name: 'A large group or a private event?' }).click()
  await guest.getByLabel('How many people').fill('40')
  await guest.getByLabel('What would you like').selectOption({ label: 'Terrace' })
  await guest.getByLabel('Name').fill('Maha')
  await guest.getByLabel('Mobile').fill('0501230012')
  await expectGoodPage(guest)
  await guest.getByRole('button', { name: 'Send the request' }).click()
  await expect(guest.getByRole('status')).toContainText('We will send you a quotation')
  await guest.evaluate(() => localStorage.setItem('mf.lang', 'ar'))
  await guest.goto(`/events/${branchId}`)
  await expect(guest.getByRole('heading', { name: 'مناسبة خاصة' })).toBeVisible()
  await expectGoodPage(guest)
  await context.close()

  await page.goto('/private-events')
  await expect(page.getByText('Request from Maha')).toBeVisible()
})
