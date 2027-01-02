import { BookingRules, floorApi, guestOrderingApi, reservationsApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'

test('an owner records how personal data is used and what went wrong', async ({ page }) => {
  await signUp(page)
  await page.goto('/settings/privacy')
  await page.getByRole('button', { name: 'Add the usual ones' }).click()
  await expect(page.getByRole('button', { name: /Table bookings/ }).first()).toBeVisible()
  await page.getByLabel('Forget guests not heard of for (months)').fill('24')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Record a breach' }).click()
  await page.getByLabel('What happened').fill('A tablet was lost')
  await page.getByLabel('What data was affected').fill('Booking names')
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('button', { name: /A tablet was lost/ })).toBeVisible()
  await expectGoodPage(page)
  await useArabic(page)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'سجل الاختراقات' })).toBeVisible()
  await expectGoodPage(page)
})

test('a guest is told the minimum charge, agrees about allergies and can read the terms', async ({
  page,
  browser,
}) => {
  const { branchId } = await signUp(page)
  await api(page.request, floorApi.quickSetup, {
    body: { areas: [{ name: 'Hall', count: 2, seats: 4 }] },
    branchId,
  })
  await api(page.request, reservationsApi.saveRules, { body: BookingRules.parse({ online: true }), branchId })
  await api(page.request, guestOrderingApi.saveShop, { body: { enabled: true }, branchId })
  await api(page.request, guestOrderingApi.saveConsumerNotice, {
    body: {
      minimumChargeFils: 5_000,
      termsEn: 'Orders are cooked when paid.',
      termsAr: 'يطهى الطلب عند الدفع.',
    },
    branchId,
  })

  const phone = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const guest = await phone.newPage()
  await guest.goto(`/book/${branchId}`)
  await expect(guest.getByText(/minimum charge of AED\s50\.00/)).toBeVisible()
  await guest.getByRole('button', { name: 'Peanuts' }).click()
  await expect(guest.getByRole('checkbox', { name: /keep my allergies/ })).toBeVisible()
  await expectGoodPage(guest)

  await guest.goto(`/order/${branchId}/terms`)
  await expect(guest.getByText('Orders are cooked when paid.')).toBeVisible()
  await expectGoodPage(guest)
  await useArabic(guest)
  await guest.reload()
  await expect(guest.getByText('يطهى الطلب عند الدفع.')).toBeVisible()
  await expectGoodPage(guest)
})
