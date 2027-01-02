import { floorApi, identityApi, orderingApi, paymentsApi } from '@mubinflow/contracts'
import type { Page } from '@playwright/test'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

/**
 * The journeys people walk with a phone or a tablet in their hand: a guest orders at the table, a waiter adds to it,
 * the kitchen makes it and the cashier takes the money. Nothing here depends on how wide the screen is, so it runs on
 * whatever device the run is set up for (playwright.config.ts).
 */

const dish = (page: Page, name: string) => page.getByRole('button', { name: new RegExp(`^${name}`) })

/** On a narrow screen the order is behind a button; on a wide one it is beside the menu. */
async function showOrder(page: Page) {
  const show = page.getByRole('button', { name: /^Order \(/ })
  if (await show.isVisible()) await show.click()
}

test('a guest orders, a waiter adds to it, the kitchen makes it and the cashier is paid', async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000)
  const company = await signUp(page)
  const { branchId } = company
  const { tables } = await stockVenue(company)
  const cards = await api(page.request, floorApi.qrCards, { branchId })
  const address = new URL(cards.find((c) => c.tableId === tables.T1)?.url ?? '').pathname

  // The guest, on a phone of their own, in Arabic.
  const guest = await (await browser.newContext({ locale: 'ar-AE' })).newPage()
  await guest.goto(address)
  await expect(guest.locator('html')).toHaveAttribute('dir', 'rtl')
  await dish(guest, 'لاتيه').click()
  await guest
    .getByRole('dialog')
    .getByRole('button', { name: /^(إضافة|أضف)/ })
    .click()
  await expectGoodPage(guest)
  await guest.getByRole('button', { name: /^اعرض طلبك/ }).click()
  await guest
    .getByRole('dialog')
    .getByRole('button', { name: /المطبخ/ })
    .click()
  await expect
    .poll(async () => (await api(page.request, orderingApi.board, { branchId })).orders.length)
    .toBe(1)
  await expectGoodPage(guest)
  await guest.context().close()

  // The waiter, on the screen this run is about.
  await api(page.request, identityApi.createUser, {
    body: {
      name: 'Sara',
      pin: '2468',
      language: 'en',
      roles: [{ branchId, builtinRole: 'cashier', roleId: null }],
    },
  })
  const { pairingCode } = await api(page.request, identityApi.createDevice, {
    body: { name: 'Floor tablet', kind: 'till' },
    branchId,
  })
  const staff = await (await browser.newContext()).newPage()
  await staff.goto('/device')
  await staff.getByLabel('Pairing code').fill(pairingCode)
  await staff.getByRole('button', { name: 'Connect' }).click()
  await staff.getByRole('button', { name: 'Sara' }).click()
  await staff.keyboard.type('2468')
  await staff.keyboard.press('Enter')
  await expect(staff).toHaveURL(/\/pos\/till$/)
  await api(staff.request, paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 20_000 }, branchId })
  await staff.goto('/pos')
  await expectGoodPage(staff)
  await staff.getByRole('button', { name: /^T1/ }).click()
  await dish(staff, 'Latte').click()
  await showOrder(staff)
  await expectGoodPage(staff)
  await staff.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(staff.getByRole('button', { name: /^T1/ })).toContainText('Ordered')

  // The kitchen sees both and marks them ready.
  await page.goto('/pos/kitchen')
  await expect(page.getByRole('article', { name: /T1/ })).toHaveCount(2)
  await expectGoodPage(page)

  // The money.
  const [order] = (await api(page.request, orderingApi.board, { branchId })).orders
  const full = await api(page.request, orderingApi.order, { params: { id: order?.id ?? '' }, branchId })
  await staff.goto(`/pos/pay/${full.checks[0]?.id}`)
  await expectGoodPage(staff)
  await staff.getByRole('button', { name: '100.00', exact: true }).click()
  await expect(staff.getByRole('heading', { name: 'Paid' })).toBeVisible()
  await expectGoodPage(staff)

  // A counter sale: what is being charged can be read back and corrected, also on the smallest phone.
  await staff.goto('/pos/counter')
  await dish(staff, 'Latte').click()
  const chooser = staff.getByRole('dialog')
  if (await chooser.isVisible()) await chooser.getByRole('button', { name: /^Add/ }).click()
  await expect(staff.getByRole('button', { name: 'One more' })).toBeInViewport({ ratio: 0.9 })
  await expect(staff.getByRole('button', { name: 'Take payment' })).toBeInViewport({ ratio: 0.9 })
  await expectGoodPage(staff)

  await useArabic(staff)
  await staff.goto('/pos')
  await expect(staff.getByRole('button', { name: /^T1/ })).toBeVisible()
  await expectGoodPage(staff)
  await staff.context().close()
})
