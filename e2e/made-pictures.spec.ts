import { guestOrderingApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

test('a picture is made, approved, and the guest is told it was made by a computer', async ({
  page,
  browser,
}) => {
  const company = await signUp(page)
  await stockVenue(company)
  const branchId = company.branchId
  await api(page.request, guestOrderingApi.saveShop, { body: { enabled: true }, branchId })

  await page.goto('/menu/made-pictures')
  const latte = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Latte' }) })
  await expect(latte.getByRole('button', { name: /^Make proposals/ })).toHaveCount(0)
  await page.getByRole('switch', { name: 'Let a service make pictures' }).click()
  // The price stands on the screen before anything is asked for.
  await expect(page.getByText(/AED.*a picture\. Used this month/)).toBeVisible()
  await expect(page.getByRole('button', { name: /^Make proposals for \d+ dishes · about AED/ })).toBeVisible()
  await latte.getByRole('button', { name: /^Make proposals · about AED/ }).click()
  await expect(latte.getByText('To approve')).toBeVisible()
  await expect(latte.getByRole('img', { name: 'Proposal 2 for Latte' })).toBeVisible()
  await expectGoodPage(page)
  await latte.getByRole('button', { name: 'Use picture 2' }).click()
  await expect(latte.getByText('Made by computer')).toBeVisible()

  const guest = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  await guest.goto(`/order/${branchId}`)
  const dish = guest.getByRole('button', { name: /^Latte/ })
  await expect(dish.getByText('Computer picture')).toBeVisible()
  await dish.click()
  await expect(guest.getByRole('dialog')).toContainText(
    'Picture made by a computer, not a photo of this dish',
  )
  await expectGoodPage(guest)
  await guest.screenshot({ path: '.data/shots/made-guest.png' })
  await page.screenshot({ path: '.data/shots/made.png' })
})

test('the computer pictures page reads in Arabic', async ({ page }) => {
  const company = await signUp(page)
  await stockVenue(company)
  await useArabic(page)
  await page.goto('/menu/made-pictures')
  await expect(page.getByRole('heading', { name: 'صور من الكمبيوتر' })).toBeVisible()
  await expectGoodPage(page)
})
