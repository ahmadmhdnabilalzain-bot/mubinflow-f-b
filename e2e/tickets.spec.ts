import { complianceApi, nightlifeApi, paymentsApi } from '@mubinflow/contracts'
import { businessDay } from '@mubinflow/core'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'

const CLUB = { venueTypes: ['nightclub' as const], alcoholLicensed: true }

test('tickets are put on sale, bought from the guest’s own phone and scanned at the door', async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000)
  const { branchId } = await signUp(page, CLUB)
  await api(page.request, paymentsApi.saveGateway, { body: { provider: 'test' } })
  // The dish entry is sold as is made when the night settings are first opened.
  await page.goto('/settings/nightlife')
  await expect
    .poll(async () => (await api(page.request, nightlifeApi.settings, { branchId })).settings.entryItemId)
    .not.toBeNull()

  const tonight = businessDay(new Date(), 5)
  await api(page.request, complianceApi.saveAnswers, { body: { answers: { events: true } }, branchId })
  const permit = await api(page.request, complianceApi.addItem, {
    body: { ruleKey: 'ticketing_permit', holderName: 'Oud night' },
    branchId,
  })
  await api(page.request, complianceApi.addRecord, {
    params: { id: permit.id },
    body: { expiresOn: '2099-01-01' },
    branchId,
  })
  const { id } = await api(page.request, nightlifeApi.createEvent, {
    body: {
      date: tonight,
      name: 'Oud night',
      nameAr: 'ليلة العود',
      doorsAt: '21:00',
      capacity: 50,
      entertainment: false,
      special: false,
      ticketed: true,
      coverFils: 0,
      creditFils: 0,
      feeFils: 0,
      promoFils: 0,
    },
    branchId,
  })
  await api(page.request, nightlifeApi.publishEvent, { params: { id }, branchId })

  await page.goto(`/nights/${id}`)
  await page.getByRole('button', { name: 'Add a kind of ticket' }).click()
  await page.getByLabel('Name (English)').last().fill('General entry')
  await page.getByLabel('Price (AED)').last().fill('100')
  await page.getByLabel('Places').fill('20')
  await page.getByLabel('Sell these on our page').click()
  await page.getByRole('button', { name: 'Save tickets' }).click()
  const link = page.getByRole('link', { name: /\/tickets\// })
  await expect(link).toBeVisible()
  await expectGoodPage(page)

  const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const guest = await context.newPage()
  await guest.goto(`/tickets/${branchId}`)
  await guest.getByRole('button', { name: /General entry/ }).click()
  await guest.getByLabel('How many').selectOption('2')
  await guest.getByLabel('Name', { exact: true }).fill('Rana')
  await guest.getByLabel('Phone').fill('0501234567')
  await guest.getByLabel(/or older/).check()
  await expectGoodPage(guest)
  await guest.getByRole('button', { name: /^Pay AED/ }).click()
  await guest.getByRole('button', { name: 'Pay', exact: false }).first().click()
  await expect(guest.getByText('You are in')).toBeVisible({ timeout: 20_000 })
  const code = await guest.getByText(/^T[0-9A-Z_-]{10}$/).innerText()
  await expectGoodPage(guest)
  await context.close()

  await page.goto('/pos/door')
  await page.getByLabel('Search, or scan a ticket').fill(code)
  await expect(page.getByText('Rana')).toBeVisible()
})

test('the ticket page reads right in Arabic', async ({ page }) => {
  const { branchId } = await signUp(page, CLUB)
  await useArabic(page)
  await page.goto(`/tickets/${branchId}`)
  await expect(page.getByText('لا تُباع تذاكر هنا')).toBeVisible()
  await expectGoodPage(page)
})
