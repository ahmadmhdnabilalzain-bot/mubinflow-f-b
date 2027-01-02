import { identityApi, paymentsApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

test('a dish left at closing is offered cheaper, taken and paid on a phone', async ({ page, browser }) => {
  const company = await signUp(page)
  const { branchId } = company
  await stockVenue(company)
  await api(page.request, identityApi.updateCompany, {
    body: { name: 'Palm Kitchen', legalName: 'Palm Kitchen LLC', trn: '100000000000003', language: 'en' },
  })
  await api(page.request, paymentsApi.saveGateway, { body: { provider: 'test' } })
  await page.goto('/leftovers')
  await page.getByText('Offer leftovers to guests').click()
  await expect(page.getByTestId('leftovers-url')).toContainText(`/leftovers/${branchId}`)
  await page.getByLabel('Dish').selectOption({ index: 1 })
  await page.getByLabel('Price now (AED)').fill('10')
  await page.getByLabel('Portions').fill('3')
  // The page reads Dubai time, four hours ahead.
  const at = (hours: number) => new Date(Date.now() + (4 + hours) * 3_600_000).toISOString().slice(0, 16)
  await page.getByLabel('Collect until').fill(at(1))
  await page.getByLabel('Use by').fill(at(3))
  await page.getByRole('button', { name: 'Offer it' }).click()
  await expect(page.getByText('0 of 3 taken')).toBeVisible()
  await expectGoodPage(page)

  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    timezoneId: 'Asia/Dubai',
  })
  const guest = await context.newPage()
  await guest.goto(`/leftovers/${branchId}`)
  await expect(guest.getByText('3 left')).toBeVisible()
  await guest.getByRole('button', { name: /^One more/ }).click()
  await guest.getByLabel('Name').fill('Huda')
  await guest.getByLabel('Mobile').fill('0501230011')
  await expectGoodPage(guest)
  await guest.getByRole('button', { name: /^Pay AED/ }).click()
  await guest.getByRole('button', { name: /^Pay/ }).click()
  await expect(guest.getByTestId('leftovers-status')).toContainText('Order number', { timeout: 20_000 })
  await expectGoodPage(guest)

  await guest.evaluate(() => localStorage.setItem('mf.lang', 'ar'))
  await guest.goto(`/leftovers/${branchId}`)
  await expect(guest.getByRole('heading', { name: 'فائض اليوم' })).toBeVisible()
  await expect(guest.getByText('بقيت حصتان')).toBeVisible()
  await expectGoodPage(guest)
  await context.close()
  await expect(page.getByText('1 of 3 taken')).toBeVisible()
})
