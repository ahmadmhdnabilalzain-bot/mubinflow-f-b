import { floorApi, guestOrderingApi, identityApi, orderingApi, paymentsApi } from '@mubinflow/contracts'
import type { Browser, Page } from '@playwright/test'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

const PHONE = { width: 390, height: 844 }

async function venue(page: Page) {
  const company = await signUp(page, { alcoholLicensed: true })
  const { tables } = await stockVenue(company)
  const cards = await api(page.request, floorApi.qrCards, { branchId: company.branchId })
  const address = (table: string) => {
    const url = cards.find((c) => c.tableId === table)?.url ?? ''
    return new URL(url).pathname
  }
  return { company, tables, address }
}

/** Somebody else's phone: its own cookies and storage, and its console errors fail the test too. */
async function phone(browser: Browser, errors: string[], arabic = false) {
  const page = await (
    await browser.newContext({ viewport: PHONE, locale: arabic ? 'ar-AE' : 'en-AE' })
  ).newPage()
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text())
  })
  page.on('pageerror', (e) => errors.push(String(e)))
  return page
}

const dish = (page: Page, name: string) => page.getByRole('button', { name: new RegExp(`^${name}`) })
const dialog = (page: Page) => page.getByRole('dialog')

test('two phones and a waiter at one table', async ({ page, browser }) => {
  const errors: string[] = []
  const { company, tables, address } = await venue(page)
  const layla = await phone(browser, errors)
  await layla.goto(address(tables.T1))
  await expect(layla.getByRole('heading', { name: 'Palm Kitchen' })).toBeVisible()
  await expect(layla.getByText('Marina · Table T1')).toBeVisible()
  await expectGoodPage(layla)
  // An old, small phone: nothing may stick out of the side.
  await layla.setViewportSize({ width: 320, height: 568 })
  await expectGoodPage(layla)
  await layla.setViewportSize(PHONE)

  // A pizza without onion and with a note, and a coffee: sent without anybody's help.
  await dish(layla, 'Margherita').click()
  await expect(dialog(layla)).toContainText('Contains: Gluten, Milk')
  await dialog(layla).getByRole('button', { name: 'No onion' }).click()
  await dialog(layla).getByLabel('A note about this dish').fill('Well done please')
  await expectGoodPage(layla)
  await dialog(layla).getByRole('button', { name: /^Add/ }).click()
  await dish(layla, 'Latte').click()
  await dialog(layla).getByRole('button', { name: /^Add/ }).click()
  await layla.getByRole('button', { name: /^See your order: 2 items/ }).click()
  await dialog(layla).getByLabel('Your name (if you like)').fill('Layla')
  await expectGoodPage(layla)
  // One person serving stands at the counter, and has to hear of it there.
  await page.goto('/pos/counter')
  await expect(page.getByRole('link', { name: /waiting/i })).toHaveCount(0)
  await dialog(layla)
    .getByRole('button', { name: /^Send to the kitchen/ })
    .click()
  await expect(layla.getByText(/Order \d+ is with the kitchen/)).toBeVisible()
  await expect(layla.getByText('Received').first()).toBeVisible()
  const bell = page.getByRole('link', { name: /waiting/i })
  await expect(bell).toBeVisible()
  await bell.click()
  await expect(page.getByRole('region', { name: 'From guests’ phones' })).toContainText(
    'Table T1 ordered from a phone',
  )

  const { orders } = await api(page.request, orderingApi.board, { branchId: company.branchId })
  expect(orders).toHaveLength(1)
  const id = orders[0]?.id ?? ''

  // The waiter adds to the same bill.
  await page.goto(`/pos/order/${id}`)
  await expect(page.getByText('Well done please')).toBeVisible()
  await page
    .getByRole('button', { name: /^Latte/ })
    .first()
    .click()
  await page.getByRole('button', { name: 'Send', exact: true }).click()

  // The second phone, in Arabic, sees what the table has.
  const omar = await phone(browser, errors, true)
  await omar.goto(address(tables.T1))
  await expect(omar.locator('html')).toHaveAttribute('dir', 'rtl')
  await expectGoodPage(omar)
  await omar.getByRole('button', { name: 'طاولتك' }).click()
  await expect(omar.getByText('طلبه Layla').first()).toBeVisible()
  await expectGoodPage(omar)

  // The kitchen starts on it, and the phones see that by themselves.
  await page.goto('/pos/kitchen')
  await expect(page.getByText('Well done please')).toBeVisible()

  // Calling the waiter reaches the floor screen.
  await omar.getByRole('button', { name: 'اطلب النادل' }).click()
  await expect(omar.getByText('أبلغنا فريقنا. سيأتي أحدهم إليك.')).toBeVisible()
  await page.goto('/pos')
  const calls = page.getByRole('region', { name: 'From guests’ phones' })
  await expect(calls).toContainText('Table T1 calls a waiter')
  await expect(calls).toContainText('Table T1 ordered from a phone')
  await expectGoodPage(page)
  // Arabic says the same, and then back.
  await page.getByRole('button', { name: 'العربية' }).click()
  await expect(page.getByText('الطاولة T1 طلبت من الهاتف')).toBeVisible()
  await expectGoodPage(page)
  await page.getByRole('button', { name: 'English' }).click()
  await calls.getByRole('button', { name: 'Done' }).first().click()
  await expect(calls.getByRole('button', { name: 'Done' })).toHaveCount(1)
  await calls.getByRole('button', { name: 'Done' }).click()
  await expect(calls).toHaveCount(0)
  expect(errors).toEqual([])
})

test('the owner sets up the online shop and somebody orders a delivery', async ({ page, browser }) => {
  const errors: string[] = []
  const { company } = await venue(page)
  await page.goto('/settings/guest-ordering')
  await page.getByRole('switch', { name: 'Take orders online' }).click()
  await page.getByRole('switch', { name: 'Delivery', exact: true }).click()
  await page.getByRole('button', { name: 'Add an area' }).click()
  await page.getByLabel('Area', { exact: true }).fill('Marina')
  await page.getByLabel('Area in Arabic').fill('المارينا')
  await page.getByLabel('Delivery fee').fill('10')
  await page.getByRole('button', { name: 'Save' }).last().click()
  await expect(page.getByRole('img', { name: 'QR code of your online shop' })).toBeVisible()
  await expectGoodPage(page)

  const guest = await phone(browser, errors)
  await guest.goto(`/order/${company.branchId}`)
  await expect(guest.getByRole('heading', { name: 'Palm Kitchen' })).toBeVisible()
  // No alcohol goes out of the door.
  await expect(dish(guest, 'Mojito')).toHaveCount(0)
  await dish(guest, 'Latte').click()
  await dialog(guest).getByRole('button', { name: /^Add/ }).click()
  await guest.getByRole('button', { name: /^See your order/ }).click()
  await dialog(guest).getByRole('button', { name: 'Delivery' }).click()
  await dialog(guest).getByLabel('Your name').fill('Noor')
  await dialog(guest).getByLabel('Mobile number').fill('050 333 3333')
  await dialog(guest).getByLabel('Building, flat and street').fill('Tower 3, flat 1204')
  await expectGoodPage(guest)
  await dialog(guest)
    .getByRole('button', { name: /^Place the order · AED\s30\.00/ })
    .click()
  await expect(guest.getByText(/Order \d+ is with the kitchen/)).toBeVisible()
  await expectGoodPage(guest)

  // Outside the opening hours an order is still taken, for later only.
  const {
    paused: _paused,
    url: _url,
    ...shop
  } = await api(page.request, guestOrderingApi.getShop, {
    branchId: company.branchId,
  })
  const hour = (ahead: number) => {
    const at = new Date(Date.now() + ahead * 3_600_000)
    return new Intl.DateTimeFormat('en-GB', { timeStyle: 'short', timeZone: 'Asia/Dubai' }).format(at)
  }
  await api(page.request, guestOrderingApi.saveShop, {
    body: { ...shop, openFrom: hour(2), openTo: hour(5) },
    branchId: company.branchId,
  })
  await guest.reload()
  await expect(guest.getByText(/We are closed now/)).toBeVisible()
  await dish(guest, 'Latte').click()
  await dialog(guest).getByRole('button', { name: /^Add/ }).click()
  await guest.getByRole('button', { name: /^See your order/ }).click()
  const place = dialog(guest).getByRole('button', { name: /^Place the order/ })
  await expect(place).toBeDisabled()
  const wanted = new Date(Date.now() + 3 * 3_600_000 + 4 * 3_600_000).toISOString().slice(0, 16)
  await dialog(guest)
    .getByLabel(/^For later/)
    .fill(wanted)
  await place.click()
  await expect(guest.getByText(/Wanted at/)).toBeVisible()

  await api(page.request, guestOrderingApi.pauseShop, { body: { paused: true }, branchId: company.branchId })
  await guest.reload()
  await expect(guest.getByText(/too busy for online orders/)).toBeVisible()

  await useArabic(page)
  await page.goto('/settings/guest-ordering')
  await expect(page.getByRole('heading', { name: 'طلب الضيوف' })).toBeVisible()
  await expectGoodPage(page)
  expect(errors).toEqual([])
})

test('a tablet at the counter takes an order and starts over', async ({ page, browser }) => {
  const errors: string[] = []
  const { company } = await venue(page)
  const { pairingCode } = await api(page.request, identityApi.createDevice, {
    body: { name: 'Counter tablet', kind: 'waiter' },
    branchId: company.branchId,
  })
  const tablet = await (await browser.newContext({ viewport: { width: 800, height: 1280 } })).newPage()
  tablet.on('pageerror', (e) => errors.push(String(e)))
  await tablet.goto('/kiosk')
  await expect(tablet.getByText('This tablet is not connected yet.', { exact: false })).toBeVisible()
  await tablet.getByRole('link', { name: 'Connect this tablet' }).click()
  await tablet.getByLabel('Pairing code').fill(pairingCode)
  await tablet.getByRole('button', { name: 'Connect' }).click()
  await expect(tablet.getByText('Nobody has a PIN yet.', { exact: false })).toBeVisible()
  await tablet.goto('/kiosk')
  await dish(tablet, 'Latte').click()
  await dialog(tablet).getByRole('button', { name: /^Add/ }).click()
  await tablet.getByRole('button', { name: /^See your order/ }).click()
  await dialog(tablet).getByLabel('Your name').fill('Sami')
  await dialog(tablet)
    .getByRole('button', { name: /^Order ·/ })
    .click()
  await expect(tablet.getByText('Please pay at the counter.')).toBeVisible()
  await expectGoodPage(tablet)
  await tablet.getByRole('button', { name: 'Next guest' }).click()
  await expect(dish(tablet, 'Latte')).toBeVisible()
  await expect(tablet.getByRole('button', { name: /^See your order/ })).toHaveCount(0)
  expect(errors).toEqual([])
})

test('a guest pays from the phone, with a tip, and keeps the receipt', async ({ page, browser }) => {
  const errors: string[] = []
  const { company, tables, address } = await venue(page)
  await api(page.request, paymentsApi.saveGateway, { body: { provider: 'test' } })
  await api(page.request, guestOrderingApi.saveSettings, {
    body: { defaultMode: 'pay' },
    branchId: company.branchId,
  })
  const guest = await phone(browser, errors)
  await guest.goto(address(tables.T1))
  await dish(guest, 'Latte').click()
  await dialog(guest).getByRole('button', { name: /^Add/ }).click()
  await guest.getByRole('button', { name: /^See your order/ }).click()
  await dialog(guest)
    .getByRole('button', { name: /^Send to the kitchen/ })
    .click()

  await guest.getByRole('button', { name: 'Pay on your phone' }).click()
  await dialog(guest).getByRole('button', { name: '5', exact: true }).click()
  await expectGoodPage(guest)
  await dialog(guest)
    .getByRole('button', { name: /^Pay AED\s25\.00/ })
    .click()
  // The gateway's own page, here the practice one.
  await guest.getByRole('button', { name: 'Pay', exact: false }).first().click()
  await expect(guest.getByText(/Paid AED\s25\.00/)).toBeVisible()
  await expect(guest.getByText('The bill is paid.', { exact: false })).toBeVisible()
  await expectGoodPage(guest)

  const [receipt] = await Promise.all([
    guest.waitForEvent('popup'),
    guest.getByRole('link', { name: 'Open the receipt' }).click(),
  ])
  await expect(receipt.getByText('Latte')).toBeVisible()
  await expectGoodPage(receipt)
  expect(errors).toEqual([])
})
