import { readFileSync } from 'node:fs'
import {
  catalogApi,
  complianceApi,
  floorApi,
  type GroupInput,
  guestOrderingApi,
  identityApi,
  ledgerApi,
  orderingApi,
  paymentsApi,
} from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import type { Page } from '@playwright/test'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { PHONE, staffScreen } from './support/staff-screen.ts'
import { stockVenue } from './support/venue.ts'

type GroupBody = GroupInput

async function venue(page: Page) {
  const company = await signUp(page, { alcoholLicensed: true })
  return { company, ...(await stockVenue(company)) }
}

const menuItem = (page: Page, name: string) => page.getByRole('button', { name: new RegExp(`^${name}`) })
const table = (page: Page, name: string) => page.getByRole('button', { name: new RegExp(`^${name}`) })
const send = (page: Page) => page.getByRole('button', { name: 'Send', exact: true })
/** A line that has been sent, in the order's own list: not one still waiting, which has + and − beside it. */
const sentLine = (page: Page, name: RegExp) =>
  page.getByRole('region', { name: 'On the order', exact: true }).getByRole('button', { name })

test('a waiter takes an order on a phone, the kitchen makes it, and a manager approves a cancel', async ({
  page,
  browser,
}) => {
  const { company } = await venue(page)
  const phone = await staffScreen(page, browser, company.branchId)
  await phone.goto('/pos')

  // Two lattes, one with oat milk: five taps from the tables to the kitchen.
  await table(phone, 'T1').click()
  await menuItem(phone, 'Latte').click()
  await menuItem(phone, 'Latte').click()
  await phone.getByRole('button', { name: 'Oat', exact: true }).click()
  await send(phone).click()
  await expect(table(phone, 'T1')).toContainText('Ordered')

  const { orders } = await api(page.request, orderingApi.board, { branchId: company.branchId })
  const first = await api(page.request, orderingApi.order, {
    params: { id: orders[0]?.id ?? '' },
    branchId: company.branchId,
  })
  expect(first.lines.map((l) => [l.name, l.qty, l.options.map((o) => o.name)])).toEqual([
    ['Latte', 1_000, ['Full fat']],
    ['Latte', 1_000, ['Oat']],
  ])

  // A table of four: pizza sizes are asked for, drinks are one tap each.
  await table(phone, 'T2').click()
  await phone.getByRole('button', { name: 'More', exact: true }).click()
  await phone.getByRole('button', { name: 'Guests, allergies and notes' }).click()
  await phone.getByRole('dialog').getByRole('button', { name: 'tree nuts', exact: true }).click()
  await phone.getByRole('button', { name: 'Save' }).click()
  await expect(phone.getByText('Allergy at this table: tree nuts')).toBeVisible()
  await menuItem(phone, 'Margherita').click()
  await phone.getByRole('button', { name: 'Cashew pesto', exact: true }).click()
  const warning = phone.getByRole('dialog', { name: 'Allergy check' })
  await expect(warning).toContainText('nuts')
  await warning.getByRole('button', { name: 'Add anyway, guest agrees' }).click()
  // Alcohol: the till asks for an ID before it goes on the order.
  await menuItem(phone, 'Mojito').click()
  const idCheck = phone.getByRole('dialog', { name: 'Check the ID' })
  await expect(idCheck).toContainText('21 or older')
  await idCheck.getByRole('button', { name: 'Emirates ID' }).click()
  await expect(idCheck).toHaveCount(0)
  await menuItem(phone, 'Latte').click()
  await menuItem(phone, 'Latte').click()
  await phone.getByLabel('Search the menu').fill('steak')
  await menuItem(phone, 'Steak').click()
  await phone.getByLabel('Weight in grams').fill('350')
  await phone.getByRole('dialog').getByRole('button', { name: 'Add', exact: true }).click()
  await send(phone).click()
  await expect(table(phone, 'T2')).toContainText('Ordered')

  // The kitchen sees the allergy first and loudest.
  await page.goto('/pos/kitchen')
  const ticket = page.getByRole('article', { name: /T2/ })
  await expect(ticket.getByText('ALLERGY: tree nuts')).toBeVisible()
  await expect(ticket.getByText('350 g')).toBeVisible()
  await ticket.getByRole('button', { name: 'I saw the allergy, start' }).click()
  await ticket.getByRole('button', { name: 'Ready', exact: true }).click()
  await expect(ticket).toHaveCount(0)
  await expect(table(phone, 'T2')).toContainText('Food ready')

  // A number key moves the other ticket on, as a bump bar would.
  const other = page.getByRole('article', { name: /T1/ })
  await page.keyboard.press('1')
  await expect(other.getByRole('button', { name: 'Ready', exact: true })).toBeVisible()

  // Cancelling something sent asks whether it was made, and needs a manager.
  await table(phone, 'T1').click()
  await phone.getByRole('button', { name: /^Order \(/ }).click()
  await sentLine(phone, /^1× Latte [\d.]+.*Oat/s).click()
  const dialog = phone.getByRole('dialog', { name: /Latte/ })
  await dialog.getByRole('button', { name: 'Guest changed their mind' }).click()
  await dialog.getByRole('button', { name: 'No, not started' }).click()
  await dialog.getByRole('button', { name: 'Cancel item' }).last().click()
  const approval = phone.getByRole('dialog', { name: /approv/i })
  await expect(approval).toBeVisible()
  await phone.keyboard.type('9753')
  await phone.keyboard.press('Enter')
  await expect(phone.getByRole('complementary')).toContainText('Cancelled: Guest changed their mind')
  await expect(other.getByText('Cancelled')).toBeVisible()
})

test('an allergy survives two screens, a move to another table and the kitchen', async ({ page }) => {
  const { company, menu, tables } = await venue(page)
  const branchId = company.branchId
  await page.setViewportSize(PHONE)
  const openWith = async (tableId: string | undefined) => {
    const order = await api(page.request, orderingApi.openOrder, {
      body: { channel: 'waiter', tableIds: [tableId ?? ''] },
      branchId,
    })
    await api(page.request, orderingApi.addLines, {
      params: { id: order.id },
      body: { lines: [{ menuItemId: menu.items.latte, qty: 1_000 }], send: true },
      branchId,
    })
    return order.id
  }
  const one = await openWith(tables.T1)

  // Somebody else saves an allergy while this screen has the form open: neither is lost.
  await page.goto(`/pos/order/${one}`)
  await page.getByRole('button', { name: 'More', exact: true }).click()
  await page.getByRole('button', { name: 'Guests, allergies and notes' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'milk', exact: true }).click()
  await api(page.request, orderingApi.updateOrder, {
    params: { id: one },
    body: { allergies: ['tree_nuts'] },
    branchId,
  })
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText(/Allergy at this table: .*nuts/)).toContainText('milk')

  // The other table's latte is on its way: bringing the allergy there has to be checked.
  const two = await openWith(tables.T2)
  await page.goto(`/pos/order/${two}`)
  await page.getByRole('button', { name: 'More', exact: true }).click()
  await page.getByRole('button', { name: 'Move items to another table' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Everything' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'T1', exact: true }).click()
  await api(page.request, orderingApi.updateOrder, {
    params: { id: two },
    body: { allergies: ['milk'] },
    branchId,
  })
  await page.getByRole('dialog').getByRole('button', { name: 'Move', exact: true }).click()

  // In the kitchen no tap moves anything on before somebody says they saw it.
  await page.setViewportSize({ width: 1366, height: 768 })
  await page.goto('/pos/kitchen')
  const first = page.getByRole('article', { name: /T1/ }).first()
  await expect(first.getByRole('button', { name: /Latte/ })).toBeDisabled()
  await expectGoodPage(page)
  await first.getByRole('button', { name: 'I saw the allergy, start' }).click()
  await expect(first.getByRole('button', { name: /Latte/ })).toBeEnabled()
})

test('a lost answer does not order twice, and a pre-order shows when it is wanted', async ({ page }) => {
  const { company, tables } = await venue(page)
  const branchId = company.branchId
  await page.setViewportSize(PHONE)
  await page.goto('/pos')
  await table(page, 'T1').click()
  await menuItem(page, 'Latte').click()

  // The server takes the order, but the answer never arrives. The screen is reloaded and sent again.
  await page.route('**/ordering/orders/*/lines', async (route) => {
    await route.fetch()
    await route.abort()
  })
  await send(page).click()
  await expect
    .poll(async () => (await api(page.request, orderingApi.board, { branchId })).orders[0]?.state)
    .toBe('ordered')
  await page.unroute('**/ordering/orders/*/lines')
  await page.reload()
  await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeDisabled()
  await page.getByRole('button', { name: 'All', exact: true }).click()
  await menuItem(page, 'Mojito').click()
  await page.getByRole('dialog', { name: 'Check the ID' }).getByRole('button', { name: 'Passport' }).click()
  await send(page).click()
  await expect(table(page, 'T1')).toContainText('Ordered')
  const order = (await api(page.request, orderingApi.board, { branchId })).orders.find((o) =>
    o.tableIds.includes(tables.T1 ?? ''),
  )
  const detail = await api(page.request, orderingApi.order, { params: { id: order?.id ?? '' }, branchId })
  expect(detail.lines.map((l) => l.name)).toEqual(['Latte', 'Mojito'])

  await page.getByRole('button', { name: 'Phone order' }).click()
  await page.getByLabel('Name', { exact: true }).fill('Mona')
  const tomorrow = new Date(Date.now() + 30 * 3_600_000).toISOString().slice(0, 16)
  await page.getByLabel('Wanted at').fill(tomorrow)
  await page.getByRole('button', { name: 'Start the order' }).click()
  // The order's own line: the phone panel beside the menu says it too.
  await expect(page.getByRole('paragraph').filter({ hasText: /^Wanted at / })).toBeVisible()
  await page.goto('/pos')
  await expect(page.getByRole('button', { name: /Mona/ })).toContainText('Wanted at')
})

test('an extra is taken twice, and the kitchen marks a dish sold out from its own screen', async ({
  page,
  browser,
}) => {
  const { company } = await venue(page)
  const branchId = company.branchId
  await page.setViewportSize(PHONE)
  await page.goto('/pos')
  await table(page, 'T1').click()
  await menuItem(page, 'Margherita').click()
  await page.getByRole('button', { name: /^Order \(/ }).click()
  await page
    .getByRole('complementary')
    .getByRole('button', { name: /Margherita/ })
    .first()
    .click()
  await page.getByRole('button', { name: /^Extra cheese/ }).click()
  await page.getByRole('button', { name: 'One more Extra cheese' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await send(page).click()
  await expect(table(page, 'T1')).toContainText('Ordered')
  const { orders } = await api(page.request, orderingApi.board, { branchId })
  const detail = await api(page.request, orderingApi.order, { params: { id: orders[0]?.id ?? '' }, branchId })
  expect(detail.lines[0]?.options.map((o) => [o.name, o.qty])).toContainEqual(['Extra cheese', 2])

  const { pairingCode } = await api(page.request, identityApi.createDevice, {
    body: { name: 'Line screen', kind: 'kitchen' },
    branchId,
  })
  await api(page.request, identityApi.createUser, {
    body: {
      name: 'Chef',
      pin: '1357',
      language: 'en',
      roles: [{ branchId, builtinRole: 'kitchen', roleId: null }],
    },
  })
  const screen = await (await browser.newContext()).newPage()
  await screen.goto('/device')
  await screen.getByLabel('Pairing code').fill(pairingCode)
  await screen.getByRole('button', { name: 'Connect' }).click()
  await screen.getByRole('button', { name: 'Chef' }).click()
  await screen.keyboard.type('1357')
  await screen.keyboard.press('Enter')
  await screen.getByRole('link', { name: 'Sold out' }).click()
  await screen
    .getByRole('listitem', { name: 'Latte' })
    .getByRole('button', { name: 'Sold out', exact: true })
    .click()
  await expect(
    screen.getByRole('listitem', { name: 'Latte' }).getByText('Sold out', { exact: true }),
  ).toBeVisible()
})

test('a beer at the counter waits for an ID', async ({ page }) => {
  await venue(page)
  await page.goto('/pos/counter')
  await menuItem(page, 'Mojito').click()
  await page.getByRole('button', { name: 'Take payment' }).click()
  const idCheck = page.getByRole('dialog', { name: 'Check the ID' })
  await idCheck.getByRole('button', { name: 'GCC ID card' }).click()
  await expect(page).toHaveURL(/\/pos\/pay\//)

  // One held for later is asked for before it is put aside: it may be paid without being sent again.
  await page.goto('/pos/counter')
  await menuItem(page, 'Mojito').click()
  await page.getByRole('button', { name: 'Hold for later' }).click()
  await idCheck.getByRole('button', { name: 'Passport' }).click()
  await expect(page.getByText(/Held as order \d+/).first()).toBeVisible()
})

test('portions left show, and held courses are fired and rushed from the order', async ({ page }) => {
  const { company, menu } = await venue(page)
  const branchId = company.branchId
  await api(page.request, catalogApi.setAvailability, {
    body: { itemId: menu.items.latte, action: 'count', remaining: 3, for: 'today' },
    branchId,
  })
  await page.setViewportSize(PHONE)
  await page.goto('/pos')
  await table(page, 'T1').click()
  await expect(menuItem(page, 'Latte')).toHaveCount(0)
  await page.getByRole('button', { name: 'All', exact: true }).click()
  await expect(menuItem(page, 'Latte')).toContainText('3 left')
  await menuItem(page, 'Latte').click()
  await expect(menuItem(page, 'Latte')).toContainText('2 left')

  // Starters and mains entered together, both kept back, then fired and rushed.
  await page.getByLabel('Course').selectOption({ label: 'Starters' })
  await menuItem(page, 'Margherita').click()
  await page.getByLabel('Course').selectOption({ label: 'Mains' })
  await menuItem(page, 'Margherita').click()
  await page.getByRole('button', { name: 'Hold Starters' }).click()
  await page.getByRole('button', { name: 'Hold Mains' }).click()
  await send(page).click()
  await table(page, 'T1').click()
  await page.getByRole('button', { name: 'Fire all' }).click()
  await expect(page.getByRole('button', { name: 'Fire all' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Rush the kitchen' }).click()
  await expect(page.getByText('The kitchen was asked to hurry').first()).toBeVisible()
  await page.goto('/pos/kitchen')
  await expect(page.getByRole('article', { name: /T1/ }).first()).toContainText('Rush')
})

test('a call from a table reaches every till screen, and a paid table waits to be cleared', async ({
  page,
  browser,
}) => {
  const { company, menu, tables } = await venue(page)
  const branchId = company.branchId
  const order = await api(page.request, orderingApi.openOrder, {
    body: { channel: 'waiter', tableIds: [tables.T4 ?? ''] },
    branchId,
  })
  const full = await api(page.request, orderingApi.addLines, {
    params: { id: order.id },
    body: { lines: [{ menuItemId: menu.items.latte, qty: 1_000 }], send: true },
    branchId,
  })
  await api(page.request, paymentsApi.openShift, { body: { drawer: 'Till', floatFils: 0 }, branchId })
  const check = full.checks[0]
  await api(page.request, paymentsApi.pay, {
    params: { id: check?.id ?? '' },
    body: { paymentId: crypto.randomUUID(), method: 'cash', amountFils: check?.openFils ?? 0 },
    branchId,
  })
  await page.setViewportSize(PHONE)
  await page.goto('/pos')
  await expect(table(page, 'T4')).toContainText('To clear')
  await expectGoodPage(page)
  await page.getByRole('button', { name: 'Table T4 cleared' }).click()
  await expect(table(page, 'T4')).toContainText('Free')

  // A guest orders a drink from their phone. It waits for a waiter, whatever screen they are on.
  // The owner has said that guests may order alcohol themselves.
  await api(page.request, complianceApi.saveServing, { body: { alcoholSelfOrder: 'allow' }, branchId })
  const cards = await api(page.request, floorApi.qrCards, { branchId })
  const guest = await (await browser.newContext({ viewport: PHONE })).newPage()
  await guest.goto(new URL(cards.find((c) => c.tableId === tables.T5)?.url ?? '').pathname)
  await page.goto(`/pos/order/${order.id}`)
  await guest.getByRole('button', { name: /^Mojito/ }).click()
  await guest.getByRole('dialog').getByRole('button', { name: /^Add/ }).click()
  await guest.getByRole('button', { name: /^See your order/ }).click()
  await guest
    .getByRole('dialog')
    .getByRole('button', { name: /^Send to the kitchen/ })
    .click()
  await page.getByRole('link', { name: '1 table is waiting' }).click()

  // Whoever accepts the drink is asked for the ID, and it reaches the bar only after that.
  await table(page, 'T5').click()
  await page.getByRole('button', { name: 'Accept and send' }).click()
  const idCheck = page.getByRole('dialog', { name: 'Check the ID' })
  await expect(idCheck).toContainText('21 or older')
  await idCheck.getByRole('button', { name: 'Emirates ID' }).click()
  await expect(page.getByRole('button', { name: 'Accept and send' })).toHaveCount(0)
})

test('a counter sale is held and picked up again, and a price is changed with a manager', async ({
  page,
}) => {
  const { company } = await venue(page)
  await page.goto('/pos/counter')
  await menuItem(page, 'Latte').click()
  await page.getByRole('button', { name: 'Hold for later' }).click()
  await expect(page.getByText(/Held as order \d+/).first()).toBeVisible()
  await page.goto('/pos')
  await page.getByRole('button', { name: /^#1/ }).click()
  await page.getByRole('complementary').getByRole('button', { name: /Latte/ }).click()
  const dialog = page.getByRole('dialog', { name: /Latte/ })
  await dialog.getByRole('button', { name: 'Price', exact: true }).click()
  await dialog.getByLabel('New price for one').fill('15')
  await dialog.getByLabel('Why').fill('Menu card')
  await dialog.getByRole('button', { name: 'Change the price' }).click()
  await expect(dialog).toHaveCount(0)
  const { orders } = await api(page.request, orderingApi.board, { branchId: company.branchId })
  expect(orders[0]?.totalFils).toBe(1_500)
})

test('a free meal is closed on the pay screen', async ({ page }) => {
  const { company, menu, tables } = await venue(page)
  const branchId = company.branchId
  const order = await api(page.request, orderingApi.openOrder, {
    body: { channel: 'waiter', tableIds: [tables.T1 ?? ''] },
    branchId,
  })
  await api(page.request, orderingApi.addLines, {
    params: { id: order.id },
    body: { lines: [{ menuItemId: menu.items.latte, qty: 1_000 }], send: true },
    branchId,
  })
  const free = await api(page.request, orderingApi.addDiscount, {
    params: { id: order.id },
    body: { kind: 'free', value: 0, reason: 'On the house' },
    branchId,
  })
  await api(page.request, paymentsApi.openShift, { body: { drawer: 'Till', floatFils: 0 }, branchId })
  await page.goto(`/pos/pay/${free.checks[0]?.id}`)
  await expect(page.getByText('being paid')).toHaveCount(0)
  await page.getByRole('button', { name: 'Close, nothing to pay' }).click()
  await expect(page.getByRole('status').getByRole('heading')).toBeVisible()
})

test('the bill is split, shown and traced in the order history', async ({ page }) => {
  await venue(page)
  await api(page.request, ledgerApi.saveHouseAccount, {
    params: { id: crypto.randomUUID() },
    body: {
      name: 'Gulf Trading LLC',
      trn: '100000000000103',
      address: 'Deira',
      limitFils: null,
    },
  })
  await page.setViewportSize(PHONE)
  await page.goto('/pos')
  await table(page, 'T3').click()
  await menuItem(page, 'Margherita').click()
  await menuItem(page, 'Mojito').click()
  await page.getByRole('dialog', { name: 'Check the ID' }).getByRole('button', { name: 'Passport' }).click()
  await send(page).click()
  await table(page, 'T3').click()
  await page.getByRole('button', { name: 'Bill', exact: true }).click()
  const bill = page.getByRole('dialog', { name: 'Bill' })
  await bill.getByRole('button', { name: 'Evenly' }).click()
  await bill.getByRole('button', { name: 'Split', exact: true }).click()
  await expect(bill.getByRole('heading', { name: 'Bill 3' })).toBeVisible()
  // A company known already is filled in from a few letters of its name.
  await bill.getByRole('button', { name: 'Invoice for a company' }).first().click()
  await bill.getByLabel('Company name').fill('gulf')
  await bill.getByRole('button', { name: /Gulf Trading LLC/ }).click()
  await expect(bill.getByLabel('Address')).toHaveValue('Deira')
  await bill.getByLabel('Emirate').selectOption('DXB')
  await bill.getByRole('button', { name: 'Save' }).click()
  await expect(bill.getByText('For Gulf Trading LLC')).toBeVisible()
  await bill.getByRole('button', { name: 'Show the bill' }).first().click()
  await expect(page.getByRole('heading', { name: 'Bill, not a tax invoice' })).toBeVisible()
  await expect(page.getByText('Total AED')).toBeVisible()

  await page.setViewportSize({ width: 1366, height: 768 })
  await page.goto('/orders')
  await page.getByRole('row', { name: /T3/ }).click()
  await expect(page.getByRole('heading', { name: /Order #/ })).toBeVisible()
  await expect(page.getByText('split the bill')).toBeVisible()
  await expect(page.getByText('showed the bill')).toBeVisible()
})

test('stations and reasons are set up, and takeaway numbers reach the pickup screen', async ({
  page,
  browser,
}) => {
  const { company } = await venue(page)
  await page.goto('/settings/kitchen-stations')
  await page.getByRole('button', { name: 'Add station' }).click()
  await page.getByLabel('Name', { exact: true }).fill('Coffee bar')
  await page.getByRole('dialog').getByRole('button', { name: 'Coffee' }).click()
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('row', { name: /Coffee bar.*Coffee/ })).toBeVisible()

  await page.goto('/settings/order-rules')
  await expect(page.getByRole('button', { name: 'Staff meal' })).toBeVisible()
  await page.getByLabel('Staff discount limit, percent').fill('15')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Saved').first()).toBeVisible()

  await page.goto('/pos')
  await page.getByRole('button', { name: 'Takeaway', exact: true }).click()
  await menuItem(page, 'Latte').click()
  await send(page).click()
  await expect(page.getByText('Sent', { exact: true }).first()).toBeVisible()

  const { pairingCode } = await api(page.request, identityApi.createDevice, {
    body: { name: 'Pickup', kind: 'customer_display' },
    branchId: company.branchId,
  })
  const screen = await (await browser.newContext()).newPage()
  await screen.goto('/device')
  await screen.getByLabel('Pairing code').fill(pairingCode)
  await screen.getByRole('button', { name: 'Connect' }).click()
  // Leaving the page earlier would break off the connecting.
  await expect(screen.getByText('No till is connected yet')).toBeVisible()
  await screen.goto('/pickup')
  await expect(screen.getByRole('region', { name: 'Preparing' }).getByRole('listitem')).toHaveText(['1'])
  await page.goto('/pos/kitchen')
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  await page.getByRole('button', { name: 'Ready', exact: true }).click()
  await expect(screen.getByRole('region', { name: 'Ready' }).getByRole('listitem')).toHaveText(['1'])
})

for (const lang of ['en', 'ar'] as const) {
  test(`ordering screens are accessible and fit a phone (${lang})`, async ({ page }) => {
    const { company, menu, tables } = await venue(page)
    const branchId = company.branchId
    const order = await api(page.request, orderingApi.openOrder, {
      body: { channel: 'waiter', tableIds: [tables.T1], covers: 2 },
      branchId,
    })
    await api(page.request, orderingApi.idCheck, {
      params: { id: order.id },
      body: { kind: 'alcohol', outcome: 'passed', document: 'emirates_id' },
      branchId,
    })
    const full = await api(page.request, orderingApi.addLines, {
      params: { id: order.id },
      body: {
        lines: [
          { menuItemId: menu.items.latte, qty: 2_000, seat: 1 },
          { menuItemId: menu.items.mojito, qty: 1_000, note: 'Less ice' },
        ],
        send: true,
      },
      branchId,
    })
    const checkId = full.checks[0]?.id ?? ''
    await api(page.request, orderingApi.printBill, { params: { id: checkId }, branchId })
    if (lang === 'ar') await useArabic(page)
    for (const size of [{ width: 1366, height: 768 }, PHONE]) {
      await page.setViewportSize(size)
      for (const path of [
        '/pos',
        `/pos/order/${order.id}`,
        '/pos/kitchen',
        `/print/bill/${checkId}`,
        '/orders',
        `/orders/${order.id}`,
        '/settings/kitchen-stations',
        '/settings/order-rules',
      ]) {
        await page.goto(path)
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
        await expect(page.getByText(lang === 'en' ? 'Loading' : 'جارٍ التحميل')).toHaveCount(0)
        await expectGoodPage(page)
      }
    }
  })
}

for (const lang of ['en', 'ar'] as const) {
  test(`others are told of items typed and not sent, and nothing is lost (${lang})`, async ({
    page,
    browser,
  }) => {
    await venue(page)
    // The other screen: signed in, with its own storage.
    const context = await browser.newContext()
    await context.addCookies(await page.context().cookies())
    const other = await context.newPage()
    if (lang === 'ar') await useArabic(other)
    const note = lang === 'en' ? 'Huda: 2 items not sent' : 'Huda: صنفان لم يُرسلا'

    await page.goto('/pos')
    await table(page, 'T1').click()
    await menuItem(page, 'Latte').click()
    await menuItem(page, 'Latte').click()

    await other.goto('/pos')
    await expect(table(other, 'T1')).toContainText(note)
    await expectGoodPage(other)
    await table(other, 'T1').click()
    await expect(other.getByRole('status').filter({ hasText: note })).toBeVisible()
    await expectGoodPage(other)

    // Still on the device it was typed on, which is not told about itself.
    await page.reload()
    await expect(page.getByRole('complementary')).toContainText('Latte')
    await expect(page.getByText(/items? not sent,/)).toHaveCount(0)
    await send(page).click()
    await expect(other.getByRole('status').filter({ hasText: note })).toHaveCount(0)
    await context.close()
  })
}

test('an option asks its own question at the till, and "on the side" reaches the order', async ({ page }) => {
  const { company } = await venue(page)
  const syrup = newId()
  const option = (name: string, more = {}) => ({
    id: newId(),
    name,
    nameAr: null,
    priceFils: 0,
    isDefault: false,
    maxQty: 1,
    addsAllergens: [],
    removesAllergens: [],
    removesTag: null,
    calories: null,
    ...more,
  })
  const save = (id: string, body: GroupBody) =>
    api(page.request, catalogApi.saveGroup, { params: { id }, body, branchId: company.branchId })
  await save(syrup, {
    kind: 'choice',
    name: 'Syrup',
    nameAr: null,
    min: 1,
    max: 1,
    options: [option('Vanilla'), option('Caramel')],
  })
  const groups = await api(page.request, catalogApi.listGroups, { branchId: company.branchId })
  const milk = groups.find((g) => g.options.some((o) => o.name === 'Oat'))
  if (!milk) throw new Error('The venue has no milk group')
  await save(milk.id, {
    kind: 'choice',
    name: milk.name,
    nameAr: milk.nameAr,
    min: milk.min,
    max: milk.max,
    options: milk.options.map((o) => ({
      ...o,
      calories: o.calories,
      followGroupId: o.name === 'Oat' ? syrup : null,
    })),
  })

  await page.goto('/pos')
  await table(page, 'T1').click()
  await menuItem(page, 'Latte').click()
  await page.getByRole('button', { name: /1× Latte/ }).click()
  const sheet = page.getByRole('dialog', { name: 'Latte' })
  await expect(sheet.getByRole('button', { name: 'Vanilla' })).toHaveCount(0)
  await sheet.getByRole('button', { name: /^Oat/ }).first().click()
  await expect(sheet.getByRole('button', { name: 'Save' })).toBeDisabled()
  await sheet.getByRole('button', { name: 'Vanilla', exact: true }).click()
  await sheet.getByRole('button', { name: 'Vanilla on the side' }).click()
  await sheet.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Vanilla (on the side)')).toBeVisible()
  await send(page).click()
  await expect(table(page, 'T1')).toContainText('Ordered')
})

test('a curbside order shows the car, and staff say when it is here', async ({ page }) => {
  const { company } = await venue(page)
  const settings = await api(page.request, orderingApi.settings, { branchId: company.branchId })
  await api(page.request, orderingApi.saveSettings, {
    body: { ...settings, curbside: true },
    branchId: company.branchId,
  })
  await page.goto('/pos')
  await page.getByRole('button', { name: 'Curbside' }).click()
  const dialog = page.getByRole('dialog', { name: 'Curbside' })
  await dialog.getByLabel('Car: plate, colour, make').fill('White Patrol 4821')
  await dialog.getByRole('button', { name: 'Start the order' }).click()
  await menuItem(page, 'Latte').click()
  await send(page).click()
  await page.goto('/pos')
  const tile = page.getByRole('button', { name: /White Patrol 4821/ })
  await tile.click()
  await page.getByRole('button', { name: 'Car is here' }).click()
  await expect(page.getByText('Curbside · White Patrol 4821 · Car here')).toBeVisible()
})

test('pressing Start the order twice makes one car order', async ({ page }) => {
  const { company } = await venue(page)
  const settings = await api(page.request, orderingApi.settings, { branchId: company.branchId })
  await api(page.request, orderingApi.saveSettings, {
    body: { ...settings, curbside: true },
    branchId: company.branchId,
  })
  await page.goto('/pos')
  await page.getByRole('button', { name: 'Curbside' }).click()
  const dialog = page.getByRole('dialog', { name: 'Curbside' })
  await dialog.getByLabel('Car: plate, colour, make').fill('Nissan 1102')
  // Both presses land before the screen has had a chance to grey the button out.
  await dialog.getByRole('button', { name: 'Start the order' }).evaluate((button: HTMLButtonElement) => {
    button.click()
    button.click()
  })
  await expect(page).toHaveURL(/\/pos\/order\//)
  await page.waitForLoadState('networkidle')
  const board = await api(page.request, orderingApi.board, { branchId: company.branchId })
  expect(board.orders.filter((o) => o.car === 'Nissan 1102')).toHaveLength(1)
})

test('a deposit is taken for an order and shown on it', async ({ page }) => {
  await venue(page)
  await page.goto('/pos')
  await page.getByRole('button', { name: 'Takeaway' }).click()
  await page.getByRole('button', { name: 'More', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Take a deposit' }).click()
  await dialog.getByLabel('Deposit amount').fill('25')
  await dialog.getByLabel('Paid by').selectOption('card')
  await dialog.getByRole('button', { name: 'Take a deposit' }).click()
  await expect(page.getByText(/Deposit held: .*25\.00/)).toBeVisible()
})

test('a table order is saved without sending, favourites come first and a left screen signs out', async ({
  page,
  browser,
}) => {
  const { company } = await venue(page)
  const settings = await api(page.request, orderingApi.settings, { branchId: company.branchId })
  const menu = await api(page.request, catalogApi.sellableMenu, {
    query: { channel: 'waiter' },
    branchId: company.branchId,
  })
  const latte = menu.items.find((i) => i.name === 'Latte')
  await api(page.request, orderingApi.saveSettings, {
    body: { ...settings, lockAfterMinutes: 2, favouriteItemIds: [latte?.id ?? ''] },
    branchId: company.branchId,
  })
  const phone = await staffScreen(page, browser, company.branchId)
  await phone.clock.install()
  await phone.goto('/pos')
  await table(phone, 'T1').click()
  await expect(phone.getByRole('button', { name: 'Favourites' })).toBeVisible()
  await menuItem(phone, 'Latte').click()
  await phone.getByRole('button', { name: 'Save without sending' }).click()
  await expect(table(phone, 'T1')).toBeVisible()
  const { orders } = await api(page.request, orderingApi.board, { branchId: company.branchId })
  const order = await api(page.request, orderingApi.order, {
    params: { id: orders[0]?.id ?? '' },
    branchId: company.branchId,
  })
  expect(order.lines.map((l) => [l.name, l.state])).toEqual([['Latte', 'draft']])

  await phone.clock.fastForward('03:00')
  await expect(phone.getByRole('button', { name: 'Sara' })).toBeVisible()
})

test('the counter hears a table that ordered by phone, and adds a first-time guest', async ({
  page,
  browser,
}) => {
  const company = await signUp(page, { venueTypes: ['cafe'] })
  const { tables } = await stockVenue(company)
  const branchId = company.branchId
  const cards = await api(page.request, floorApi.qrCards, { branchId })
  const address = new URL(cards.find((c) => c.tableId === tables.T1)?.url ?? '').pathname
  await api(page.request, guestOrderingApi.saveSettings, {
    body: { tableCheck: 'none', defaultMode: 'order', areaModes: {}, callWaiter: true },
    branchId,
  })
  await page.goto('/pos/counter')
  await expect(page.getByRole('button', { name: 'Turn the sound off' })).toBeVisible()
  // Somebody else's phone, at table T1: nothing has to be accepted.
  const guest = await (await browser.newContext({ viewport: PHONE })).newPage()
  await guest.goto(address)
  await guest.getByRole('button', { name: /^Latte/ }).click()
  await guest.getByRole('dialog').getByRole('button', { name: /^Add/ }).click()
  await guest.getByRole('button', { name: /^See your order/ }).click()
  await guest
    .getByRole('dialog')
    .getByRole('button', { name: /^Send to the kitchen/ })
    .click()
  await expect(guest.getByText(/is with the kitchen/)).toBeVisible()
  await expect(page.getByRole('link', { name: '1 table is waiting' })).toBeVisible()
  await page.goto('/pos')
  await expect(table(page, 'T1')).toContainText('New from the guest')
  await table(page, 'T1').click()
  await expect(page.getByRole('link', { name: /is waiting/ })).toHaveCount(0)

  await page.goto('/pos/counter')
  await menuItem(page, 'Latte').click()
  await page.getByLabel('Name for the cup').fill('Rashed')
  await page.getByRole('button', { name: /guest/i }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Phone, name or regular number').fill('050 765 4321')
  await dialog.getByLabel('Name', { exact: true }).fill('Rashed')
  await dialog.getByRole('button', { name: 'Add this guest' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByLabel('Name for the cup')).toHaveValue('Rashed')
})

test('an offer on the order reaches the bill, and so does a coupon', async ({ page }) => {
  const { company } = await venue(page)
  await page.goto('/menu/prices')
  await page.getByRole('tab', { name: 'Offers on the order' }).click()
  await page.getByRole('button', { name: 'New offer on the order' }).click()
  const panel = page.getByRole('dialog')
  await panel.getByLabel('Name (English)').fill('Two for one')
  await panel.getByRole('group', { name: 'When these are ordered' }).getByLabel('Latte').check()
  await panel.getByRole('group', { name: 'These get cheaper' }).getByLabel('Latte').check()
  await panel.getByRole('button', { name: 'Save offer' }).click()
  await expect(page.getByRole('row', { name: /Two for one/ })).toBeVisible()

  await page.getByRole('button', { name: 'New offer on the order' }).click()
  await panel.getByLabel('Name (English)').fill('Welcome')
  await panel.getByLabel('What it does').selectOption('coupon')
  await panel.getByLabel('Percent off (100 is free)').fill('10')
  await panel.getByLabel('Code', { exact: true }).fill('welcome')
  await panel.getByRole('button', { name: 'Save offer' }).click()
  await expect(page.getByRole('row', { name: /Welcome.*WELCOME/ })).toBeVisible()

  await page.setViewportSize(PHONE)
  await page.goto('/pos')
  await table(page, 'T1').click()
  // The offer takes two of them; the coupon finds the third.
  await menuItem(page, 'Latte').click()
  await menuItem(page, 'Latte').click()
  await menuItem(page, 'Latte').click()
  await send(page).click()
  await expect(table(page, 'T1')).toContainText('Ordered')
  await table(page, 'T1').click()
  await page.getByRole('button', { name: 'More', exact: true }).click()
  await page.getByRole('button', { name: 'Coupon code' }).click()
  await page.getByRole('dialog').getByLabel('Coupon code').fill('welcome')
  await page.getByRole('button', { name: 'Use this code' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)

  const { orders } = await api(page.request, orderingApi.board, { branchId: company.branchId })
  const order = await api(page.request, orderingApi.order, {
    params: { id: orders[0]?.id ?? '' },
    branchId: company.branchId,
  })
  // Three taps of the same drink are one line, which names both offers behind its discount.
  const price = order.lines[0]?.unitPriceFils ?? 0
  expect(order.discounts.map((d) => d.reason)).toEqual(['Two for one, Welcome'])
  expect(order.totals.discountFils).toBe(price + Math.round(price / 10))
})

test('a slow answer to one split does not take away the next one being chosen', async ({ page }) => {
  const company = await signUp(page)
  const { menu, tables } = await stockVenue(company)
  const branchId = company.branchId
  const opened = await api(page.request, orderingApi.openOrder, {
    body: { channel: 'waiter', tableIds: [tables.T1], covers: 2 },
    branchId,
  })
  await api(page.request, orderingApi.addLines, {
    params: { id: opened.id },
    body: { lines: [{ menuItemId: menu.items.margherita, qty: 1_000 }], send: true },
    branchId,
  })
  await page.goto(`/pos/order/${opened.id}`)
  await page.getByRole('button', { name: 'Bill', exact: true }).click()
  const dialog = page.getByRole('dialog')
  let answer = () => {}
  const held = new Promise<void>((resolve) => {
    answer = resolve
  })
  await page.route(`**/orders/${opened.id}/split`, async (route) => {
    const response = await route.fetch()
    await held
    await route.fulfill({ response })
  })
  const answered = page.waitForResponse((r) => r.url().endsWith('/split'))
  await dialog.getByRole('button', { name: 'By percent', exact: true }).click()
  await dialog.getByLabel('Person 1 pays, %').fill('50')
  await dialog.getByRole('button', { name: 'Split', exact: true }).click()
  await dialog.getByRole('button', { name: 'By item', exact: true }).click()
  answer()
  await answered
  // The two new bills show that the answer has arrived.
  await expect(dialog.getByRole('button', { name: 'One bill again', exact: true })).toBeVisible()
  await expect(dialog.getByRole('group', { name: 'Separate bill 1' })).toBeVisible()
})

for (const lang of ['en', 'ar'] as const) {
  test(`a bill is split by percent, between several people and with a shared dish (${lang})`, async ({
    page,
  }) => {
    const company = await signUp(page, { alcoholLicensed: true })
    const { menu, tables } = await stockVenue(company)
    const branchId = company.branchId
    const opened = await api(page.request, orderingApi.openOrder, {
      body: { channel: 'waiter', tableIds: [tables.T1], covers: 3 },
      branchId,
    })
    await api(page.request, orderingApi.addLines, {
      params: { id: opened.id },
      body: {
        lines: [menu.items.margherita, menu.items.latte].map((menuItemId) => ({ menuItemId, qty: 1_000 })),
        send: true,
      },
      branchId,
    })
    const words =
      lang === 'en'
        ? {
            bill: 'Bill',
            percent: 'By percent',
            amount: 'By amount',
            items: 'By item',
            split: 'Split',
            person: (n: number) => `Person ${n} pays, %`,
            pays: (n: number) => `Person ${n} pays`,
            more: 'Another person',
            anotherBill: 'Another bill',
            separate: (n: number) => `Separate bill ${n}`,
            pizza: /Margherita/,
          }
        : {
            bill: 'الحساب',
            percent: 'حسب النسبة',
            amount: 'حسب المبلغ',
            items: 'حسب الأصناف',
            split: 'تقسيم',
            person: (n: number) => `يدفع الشخص ${n}، %`,
            pays: (n: number) => `يدفع الشخص ${n}`,
            more: 'شخص آخر',
            anotherBill: 'حساب آخر',
            separate: (n: number) => `حساب منفصل ${n}`,
            pizza: /مارغريتا/,
          }
    if (lang === 'ar') await useArabic(page)
    await page.setViewportSize(PHONE)
    await page.goto(`/pos/order/${opened.id}`)
    await page.getByRole('button', { name: words.bill, exact: true }).click()
    const dialog = page.getByRole('dialog')
    const go = () => dialog.getByRole('button', { name: words.split, exact: true }).click()
    const totals = async () =>
      (await api(page.request, orderingApi.order, { params: { id: opened.id }, branchId })).checks
        .map((c) => c.totals.totalFils)
        .filter((fils) => fils > 0)

    await dialog.getByRole('button', { name: words.percent, exact: true }).click()
    await dialog.getByLabel(words.person(1)).fill('50')
    await dialog.getByRole('button', { name: words.more }).click()
    await dialog.getByLabel(words.person(2)).fill('30')
    await expectGoodPage(page)
    await go()
    await expect.poll(totals).toEqual([3_250, 1_950, 1_300])

    await dialog.getByRole('button', { name: words.amount, exact: true }).click()
    await dialog.getByLabel(words.pays(1), { exact: true }).fill('10')
    await dialog.getByRole('button', { name: words.more }).click()
    await dialog.getByLabel(words.pays(2), { exact: true }).fill('20')
    await go()
    await expect.poll(totals).toEqual([1_000, 2_000, 3_500])

    // The pizza goes on two bills, so each has half of it. The coffee stays by itself.
    await dialog.getByRole('button', { name: words.items, exact: true }).click()
    await dialog
      .getByRole('group', { name: words.separate(1) })
      .getByRole('button', { name: words.pizza })
      .click()
    await dialog.getByRole('button', { name: words.anotherBill }).click()
    await dialog
      .getByRole('group', { name: words.separate(2) })
      .getByRole('button', { name: words.pizza })
      .click()
    await expectGoodPage(page)
    await go()
    await expect.poll(totals).toEqual([2_000, 2_250, 2_250])
  })
}

test('equal dishes are told apart when a bill is split, and each seat’s bill says its seat', async ({
  page,
}) => {
  const company = await signUp(page, { alcoholLicensed: true })
  const { menu, tables } = await stockVenue(company)
  const branchId = company.branchId
  const opened = await api(page.request, orderingApi.openOrder, {
    body: { channel: 'waiter', tableIds: [tables.T1], covers: 2 },
    branchId,
  })
  await api(page.request, orderingApi.addLines, {
    params: { id: opened.id },
    body: {
      lines: [1, 2, 2].map((seat) => ({ menuItemId: menu.items.latte, qty: 1_000, seat })),
      send: true,
    },
    branchId,
  })
  await page.goto(`/pos/order/${opened.id}`)
  await page.getByRole('button', { name: 'Bill', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'By item', exact: true }).click()
  const dishes = dialog.getByRole('group', { name: 'Separate bill 1' }).getByRole('button')
  const names = await dishes.allInnerTexts()
  expect(new Set(names).size).toBe(3)
  expect(names[0]).toContain('Seat 1')
  expect(names[0]).toContain('AED')
  await dialog.getByRole('button', { name: 'By seat', exact: true }).click()
  await expect(dialog.getByRole('heading', { name: /· Seat 1$/ })).toBeVisible()
  await expect(dialog.getByRole('heading', { name: /· Seat 2$/ })).toBeVisible()
})

test('cancelling again after the answer got lost takes off one dish, not two', async ({ page }) => {
  const { company, tables } = await venue(page)
  const branchId = company.branchId
  const opened = await api(page.request, orderingApi.openOrder, {
    body: { channel: 'waiter', tableIds: [tables.T1 ?? ''] },
    branchId,
  })
  await page.setViewportSize(PHONE)
  await page.goto(`/pos/order/${opened.id}`)
  for (const _ of [1, 2, 3]) await menuItem(page, 'Latte').click()
  await send(page).click()
  // A table's order is sent once the screen is back at the tables.
  await expect(page).toHaveURL(/\/pos$/)
  await page.goto(`/pos/order/${opened.id}`)
  await page.getByRole('button', { name: /^Order \(/ }).click()
  await sentLine(page, /^3× Latte /).click()
  const dialog = page.getByRole('dialog', { name: /Latte/ })
  await dialog.getByRole('button', { name: 'One less' }).click()
  await dialog.getByRole('button', { name: 'One less' }).click()
  await dialog.getByRole('button', { name: 'Guest changed their mind' }).click()
  await dialog.getByRole('button', { name: 'No, not started' }).click()
  await page.route('**/ordering/lines/*/cancel', async (route) => {
    await route.fetch()
    await route.abort()
  })
  await dialog.getByRole('button', { name: 'Cancel item' }).last().click()
  const cancelled = async () =>
    (await api(page.request, orderingApi.order, { params: { id: opened.id }, branchId })).lines
      .filter((l) => l.state === 'cancelled')
      .reduce((sum, l) => sum + l.qty / 1000, 0)
  await expect.poll(cancelled).toBe(1)
  await page.unroute('**/ordering/lines/*/cancel')
  await dialog.getByRole('button', { name: 'Cancel item' }).last().click()
  await expect(dialog).toBeHidden()
  expect(await cancelled()).toBe(1)
})

test('a manager on another page sees what is asked, with dish and amount, and says yes there', async ({
  page,
  browser,
}) => {
  const { company, menu, tables } = await venue(page)
  const branchId = company.branchId
  const waiter = await staffScreen(page, browser, branchId)
  const opened = await api(page.request, orderingApi.openOrder, {
    body: { channel: 'waiter', tableIds: [tables.T1 ?? ''] },
    branchId,
  })
  await api(page.request, orderingApi.addLines, {
    params: { id: opened.id },
    body: { lines: [{ menuItemId: menu.items.margherita, qty: 1_000 }], send: true, holdCourses: [] },
    branchId,
  })
  // The manager is looking at something else altogether.
  await page.goto('/team/staff')
  await waiter.goto(`/pos/order/${opened.id}`)
  await waiter.getByRole('button', { name: /^Order \(/ }).click()
  await waiter
    .getByRole('complementary')
    .getByRole('button', { name: /Margherita/ })
    .click()
  const dialog = waiter.getByRole('dialog', { name: /Margherita/ })
  await dialog.getByRole('button', { name: 'Guest changed their mind' }).click()
  await dialog.getByRole('button', { name: 'No, not started' }).click()
  await dialog.getByRole('button', { name: 'Cancel item' }).last().click()
  await waiter.getByRole('button', { name: /Ask a manager/ }).click()

  const asked = page.getByRole('region', { name: 'Waiting for your answer' })
  await expect(asked).toContainText('Margherita')
  await expect(asked).toContainText('AED 45.00')
  await expectGoodPage(page)
  await asked.getByRole('button', { name: 'Approve' }).click()
  await expect(asked).toHaveCount(0)
  await expect(dialog).toBeHidden({ timeout: 10_000 })
})

test('a saved line is sent only after the waiter has seen what it costs now', async ({ page }) => {
  const { company, menu, tables } = await venue(page)
  const branchId = company.branchId
  const price = (priceFils: number) =>
    api(page.request, catalogApi.editItems, {
      body: { itemIds: [menu.items.latte], changes: { priceFils } },
    })
  await price(1_000)
  const opened = await api(page.request, orderingApi.openOrder, {
    body: { channel: 'waiter', tableIds: [tables.T1 ?? ''] },
    branchId,
  })
  await api(page.request, orderingApi.addLines, {
    params: { id: opened.id },
    body: {
      lines: [
        {
          menuItemId: menu.items.latte,
          qty: 1_000,
          options: [{ optionId: menu.options['Full fat'] ?? '', qty: 1 }],
        },
      ],
    },
    branchId,
  })
  await price(2_000)
  await page.setViewportSize(PHONE)
  await page.goto(`/pos/order/${opened.id}`)
  await send(page).click()
  const asked = page.getByRole('dialog', { name: 'The price has changed' })
  await expect(asked).toContainText('Latte: was AED 10.00, now AED 20.00')
  await expectGoodPage(page)
  await asked.getByRole('button', { name: 'Send at the new price' }).click()
  await expect(page).toHaveURL(/\/pos$/)
  const order = await api(page.request, orderingApi.order, { params: { id: opened.id }, branchId })
  expect(order.lines.map((l) => [l.state, l.unitPriceFils])).toEqual([['sent', 2_000]])
})

test('a price change asked from the till shows the manager both prices', async ({ page, browser }) => {
  const { company, menu, tables } = await venue(page)
  const branchId = company.branchId
  const waiter = await staffScreen(page, browser, branchId)
  const opened = await api(page.request, orderingApi.openOrder, {
    body: { channel: 'waiter', tableIds: [tables.T1 ?? ''] },
    branchId,
  })
  const order = await api(page.request, orderingApi.addLines, {
    params: { id: opened.id },
    body: { lines: [{ menuItemId: menu.items.margherita, qty: 1_000 }], send: true },
    branchId,
  })
  await page.goto('/team/staff')
  await api(waiter.request, identityApi.askApproval, {
    body: {
      permission: 'ordering.change_price',
      branchId,
      action: {
        method: 'PUT',
        path: `/ordering/lines/${order.lines[0]?.id}/price`,
        body: { unitPriceFils: 100, reason: 'Agreed at the table' },
      },
    },
    branchId,
  })
  const asked = page.getByRole('region', { name: 'Waiting for your answer' })
  await expect(asked).toContainText('Margherita')
  await expect(asked).toContainText('from AED 45.00 to AED 1.00')
})

test('a dish that came back is cooked again first, and the owner sees it in the book', async ({
  page,
  browser,
}) => {
  const { company } = await venue(page)
  const phone = await staffScreen(page, browser, company.branchId)
  await phone.goto('/pos')
  await table(phone, 'T1').click()
  await menuItem(phone, 'Latte').click()
  await send(phone).click()
  await expect(table(phone, 'T1')).toContainText('Ordered')

  await table(phone, 'T1').click()
  await phone.getByRole('button', { name: /^Order \(/ }).click()
  await sentLine(phone, /Latte/).click()
  await phone.getByRole('dialog').getByRole('button', { name: 'This came back' }).click()
  const back = phone.getByTestId('came-back')
  await back.getByRole('button', { name: 'Cold', exact: true }).click()
  await back.getByRole('button', { name: 'Kitchen', exact: true }).click()
  await back.getByRole('button', { name: 'Made again' }).click()
  await back.getByRole('button', { name: 'Record it' }).click()
  await expect(back).toHaveCount(0)

  await page.goto('/pos/kitchen')
  await expect(page.getByText('Made again. First in line')).toBeVisible()
  // A plate that comes back after it was handed out is found among what is done.
  const first = page.getByRole('article').filter({ hasNotText: 'Made again' }).first()
  await first.getByRole('button', { name: /^Start/ }).click()
  await first.getByRole('button', { name: /^Ready/ }).click()
  await page.getByRole('region', { name: 'Ready to hand out' }).getByRole('button').click()
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'This came back: Latte' }).click()
  await expect(page.getByRole('dialog', { name: /This came back/ }).getByTestId('came-back')).toBeVisible()
  await expectGoodPage(page)

  await page.goto('/returns')
  await expect(page.getByTestId('returns-count')).toHaveText('1')
  await expect(page.getByRole('table', { name: 'What was wrong' })).toContainText('Cold')
  await expect(page.getByText(/Latte × 1/)).toBeVisible()
  await expectGoodPage(page)
  await useArabic(page)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'الأطباق المرتجعة' })).toBeVisible()
  await expectGoodPage(page)

  await phone.goto('/came-back')
  await phone.getByLabel('Your side').fill('The pass was full')
  await phone.getByRole('button', { name: 'Add my side' }).click()
  await expect(phone.getByText('The pass was full').first()).toBeVisible()
  await expectGoodPage(phone)
})

test('a split by percent reads a decimal as typed and says why it cannot be made', async ({ page }) => {
  const company = await signUp(page)
  const { menu, tables } = await stockVenue(company)
  const branchId = company.branchId
  const opened = await api(page.request, orderingApi.openOrder, {
    body: { channel: 'waiter', tableIds: [tables.T1], covers: 2 },
    branchId,
  })
  await api(page.request, orderingApi.addLines, {
    params: { id: opened.id },
    body: { lines: [{ menuItemId: menu.items.margherita, qty: 1_000 }], send: true },
    branchId,
  })
  await page.goto(`/pos/order/${opened.id}`)
  await page.getByRole('button', { name: 'Bill', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'By percent', exact: true }).click()
  const first = dialog.getByLabel('Person 1 pays, %')
  const split = dialog.getByRole('button', { name: 'Split', exact: true })

  await first.fill('125')
  await expect(split).toBeDisabled()
  await expect(dialog.getByText('Together the shares must stay under 100%.')).toBeVisible()
  await first.fill('12.555')
  await expect(split).toBeDisabled()
  await expect(dialog.getByText('Type a share such as 25 or 12.5.')).toBeVisible()
  await first.fill('12.5')
  await expect(first).toHaveValue('12.5')
  await expect(dialog.getByText('Person 2 pays the rest: 87.5%')).toBeVisible()
  await split.click()
  const totals = async () =>
    (await api(page.request, orderingApi.order, { params: { id: opened.id }, branchId })).checks
      .map((c) => c.totals.totalFils)
      .filter((fils) => fils > 0)
      .sort((a, b) => a - b)
  await expect.poll(async () => (await totals()).length).toBe(2)
  const [small = 0, large = 0] = await totals()
  expect(Math.abs(small - (small + large) * 0.125)).toBeLessThanOrEqual(1)
})

for (const lang of ['en', 'ar'] as const) {
  test(`a fire drill without the card machine is walked through and ticked off (${lang})`, async ({
    page,
  }) => {
    const company = await signUp(page)
    const venueStock = await stockVenue(company)
    const words = JSON.parse(
      readFileSync(`apps/web/src/shared/i18n/locales/ordering/${lang}.json`, 'utf8'),
    ) as Record<string, string>
    const say = (key: string) => words[key] as string
    if (lang === 'ar') await useArabic(page)
    await page.goto('/pos/practice')
    await page.getByRole('button', { name: say('drill.no_card.start') }).click()
    await expect(page.getByText(say('drill.no_card.banner'))).toBeVisible()
    await expect(page.locator('li[data-done="false"]')).toHaveCount(2)
    await expectGoodPage(page)

    // Walked through: an order to the kitchen, and cash for it.
    const { menu } = venueStock
    const order = await api(page.request, orderingApi.openOrder, {
      body: { channel: 'counter' },
      branchId: company.branchId,
    })
    const sent = await api(page.request, orderingApi.addLines, {
      params: { id: order.id },
      body: { lines: [{ menuItemId: menu.items.latte, qty: 1_000 }], send: true },
      branchId: company.branchId,
    })
    const check = sent.checks[0]
    await api(page.request, paymentsApi.pay, {
      params: { id: check?.id ?? '' },
      body: { paymentId: newId(), method: 'cash', amountFils: check?.totals.totalFils ?? 0 },
      branchId: company.branchId,
    })
    await page.reload()
    await expect(page.locator('li[data-done="true"]')).toHaveCount(2)
    await expect(page.getByText(say('drill.passed'))).toBeVisible()
    await expectGoodPage(page)
  })
}
