import { guestOrderingApi, orderingApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

test('a slip goes out with a takeaway and its code takes money off an online order', async ({
  page,
  browser,
}) => {
  const company = await signUp(page)
  const { menu } = await stockVenue(company)
  const branchId = company.branchId
  await api(page.request, guestOrderingApi.saveShop, { body: { enabled: true }, branchId })

  await page.goto('/offers')
  await page.getByRole('switch', { name: 'Hand out slips' }).click()
  await page.getByRole('switch', { name: 'Takeaway' }).click()
  await expect(page.getByText(/many forbid slips/)).toBeVisible()
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Saved', { exact: true }).first()).toBeVisible()
  await expectGoodPage(page)

  const order = await api(page.request, orderingApi.openOrder, {
    body: { channel: 'takeaway', customerName: 'Sami' },
    branchId,
  })
  await api(page.request, orderingApi.addLines, {
    params: { id: order.id },
    body: { send: true, holdCourses: [], lines: [{ menuItemId: menu.items.latte, qty: 1_000 }] },
    branchId,
  })
  // The slip is made from the event of the sending.
  await expect
    .poll(async () => {
      const report = await api(page.request, orderingApi.offerReport, {
        query: { from: '2020-01-01', to: '2099-01-01' },
        branchId,
      })
      return report.issued
    })
    .toBe(1)
  await page.goto(`/print/offer/${order.id}`)
  await expect(page.getByText('10% off your next order')).toBeVisible()
  const { code } = await api(page.request, orderingApi.offerSlip, { params: { id: order.id }, branchId })
  await expect(page.getByText(code)).toBeVisible()
  await expectGoodPage(page)

  const guest = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  await guest.goto(`/order/${branchId}`)
  await guest.getByRole('button', { name: /^Latte/ }).click()
  await guest.getByRole('dialog').getByRole('button', { name: /^Add/ }).click()
  await guest.getByRole('button', { name: /^See your order/ }).click()
  const cart = guest.getByRole('dialog')
  await cart.getByLabel('Your name').fill('Noor')
  await cart.getByLabel('Mobile number').fill('050 333 3333')
  await cart.getByLabel('Code from your last order').fill(code)
  await cart.getByRole('button', { name: 'Check' }).click()
  await expect(cart.getByRole('status')).toContainText('10% comes off')
  await expectGoodPage(guest)
  await cart.getByRole('button', { name: /^Place the order/ }).click()
  await expect(guest.getByText(/Order \d+/).first()).toBeVisible()

  await page.goto('/offers')
  await expect(page.getByRole('cell', { name: code })).toBeVisible()
  const report = await api(page.request, orderingApi.offerReport, {
    query: { from: '2020-01-01', to: '2099-01-01' },
    branchId,
  })
  expect(report.redeemed).toBe(1)
})

test('the offers page reads in Arabic', async ({ page }) => {
  await signUp(page)
  await useArabic(page)
  await page.goto('/offers')
  await expect(page.getByRole('heading', { name: 'عروض الطلب القادم' })).toBeVisible()
  await expect(page.getByText('لا قسائم بعد')).toBeVisible()
  await expectGoodPage(page)
})
