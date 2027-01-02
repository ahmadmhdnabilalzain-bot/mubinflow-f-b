import { identityApi, leavingApi, supportAccessApi } from '@mubinflow/contracts'
import { addDays, localDate } from '@mubinflow/core'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { newSeller, signInToConsole } from './support/seller.ts'

test.describe.configure({ timeout: 90_000 })

test('the seller sees who asked support in and why, and who is leaving', async ({ page, browser }) => {
  const email = await newSeller()
  const seller = await (await browser.newContext()).newPage()
  await signInToConsole(seller, email)
  await signUp(page)
  const { company } = await api(page.request, identityApi.me)
  await api(page.request, supportAccessApi.allowSupport, {
    body: { hours: 8, reason: 'The kitchen printer stopped' },
  })
  await api(page.request, leavingApi.leave, {
    body: { closeOn: addDays(localDate(new Date()), 40), reason: 'Closing the shop' },
  })

  await seller.goto(`/operator/customers/${company.id}`)
  await expect(seller.getByText('Support asked in', { exact: true })).toBeVisible()
  await expect(seller.getByText('Leaving', { exact: true })).toBeVisible()
  await expect(seller.getByText(/^Closes on /)).toBeVisible()
  await expect(seller.getByText('Why: The kitchen printer stopped')).toBeVisible()
  await expectGoodPage(seller)
  await seller.screenshot({ path: 'test-results/seller-month-en.png', fullPage: true })

  await useArabic(seller)
  await seller.reload()
  await expect(seller.getByText('طُلب الدعم', { exact: true })).toBeVisible()
  await expect(seller.getByText('سيغادر', { exact: true })).toBeVisible()
  await expectGoodPage(seller)
  await seller.screenshot({ path: 'test-results/seller-month-ar.png', fullPage: true })
})
