import { identityApi, orderingApi, paymentsApi } from '@mubinflow/contracts'
import type { Page } from '@playwright/test'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

const PHONE = { width: 390, height: 844 }

/** A restaurant with a tax number, a menu and tables. */
async function venue(page: Page) {
  const company = await signUp(page, { alcoholLicensed: true })
  await api(page.request, identityApi.updateCompany, {
    body: { name: 'Palm Kitchen', legalName: 'Palm Kitchen LLC', trn: '100000000000003', language: 'en' },
  })
  return { company, ...(await stockVenue(company)) }
}

const menuItem = (page: Page, name: string) => page.getByRole('button', { name: new RegExp(`^${name}`) })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

async function tableOrder(page: Page, branchId: string, tableId: string, menuItemIds: string[]) {
  const order = await api(page.request, orderingApi.openOrder, {
    body: { channel: 'waiter', tableIds: [tableId], covers: 2 },
    branchId,
  })
  // The waiter saw an ID: a mojito may be among them.
  await api(page.request, orderingApi.idCheck, {
    params: { id: order.id },
    body: { kind: 'alcohol', outcome: 'passed', document: 'emirates_id' },
    branchId,
  })
  return api(page.request, orderingApi.addLines, {
    params: { id: order.id },
    body: { lines: menuItemIds.map((menuItemId) => ({ menuItemId, qty: 1_000 })), send: true },
    branchId,
  })
}

test('a cashier opens a shift, sells a coffee for cash, prints and closes the drawer', async ({ page }) => {
  await venue(page)
  await page.goto('/pos/till')
  await expect(page.getByText('No shift is open')).toBeVisible()
  await page.getByRole('link', { name: 'Open shift' }).click()
  await page.getByLabel('Cash in the drawer to start with').fill('200')
  await button(page, 'Open shift').click()
  await expect(page.getByRole('heading', { name: /Shift 1/ })).toBeVisible()

  // Coffee, money, done: three taps after the drink.
  await page.getByRole('link', { name: 'Counter sale' }).click()
  await menuItem(page, 'Latte').click()
  await button(page, 'Take payment').click()
  await button(page, '50.00').click()
  await expect(page.getByRole('heading', { name: 'Paid' })).toBeVisible()
  await expect(page.getByText('Change')).toBeVisible()
  await expect(page.getByText('AED\u00a030.00')).toBeVisible()
  await button(page, 'Print receipt').click()
  await expect(page.getByRole('heading', { name: /Tax Invoice/ })).toBeVisible()

  await page.goto('/pos/shift')
  await button(page, 'Open drawer, no sale').click()
  const drawer = page.getByRole('dialog')
  await drawer.getByLabel('Reason').fill('Change for a guest')
  await drawer.getByRole('button', { name: 'Open drawer, no sale' }).click()
  await expect(drawer).toBeHidden()

  await button(page, 'Close shift').click()
  await page.getByLabel('How many of 200.00').fill('1')
  await button(page, 'I have counted').click()
  await expect(page.getByText('AED 20.00 short')).toBeVisible()
  await page.getByLabel('Why is it different?').fill('Counted the float only')
  await button(page, 'Close shift').click()
  await expect(page.getByRole('heading', { name: 'Shift 1 is closed' })).toBeVisible()

  await page.goto('/money/shifts')
  await expect(page.getByRole('row', { name: /Huda/ })).toContainText('short')
  await page.goto('/money/payments')
  await expect(page.getByRole('row', { name: /Cash/ })).toBeVisible()
})

test('a table pays in parts, a card in doubt is settled, and money goes back', async ({ page }) => {
  const { company, menu, tables } = await venue(page)
  await tableOrder(page, company.branchId, tables.T1, [menu.items.margherita, menu.items.mojito])
  await api(page.request, paymentsApi.openShift, {
    body: { drawer: 'Till 1', floatFils: 20_000 },
    branchId: company.branchId,
  })
  await page.goto('/pos/till')
  await button(page, 'T1')
    .or(page.getByRole('button', { name: /^T1/ }))
    .first()
    .click()

  // Half by card, and the terminal gives no answer.
  await button(page, '1 of 2').click()
  await page.getByRole('button', { name: /^Card ·/ }).click()
  await button(page, 'Not sure').click()
  await expect(page.getByText('Card payment not confirmed')).toBeVisible()
  await button(page, 'The card was charged').click()
  await page.getByRole('dialog').getByRole('button', { name: 'The card was charged' }).click()
  await expect(page.getByText('Card payment not confirmed')).toBeHidden()

  await button(page, 'Exact amount').click()
  await expect(page.getByRole('heading', { name: 'Paid' })).toBeVisible()

  await page.goto('/pos/sales')
  await page.getByRole('link', { name: 'Refund' }).click()
  await button(page, 'Everything').click()
  await page.getByLabel('Why?').fill('Wrong table')
  await button(page, 'Show what goes back').click()
  await page.getByRole('button', { name: /^Give back AED/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Done on the terminal' }).click()
  await expect(page.getByRole('heading', { name: /given back/ })).toBeVisible()
  await expect(page.getByText('Everything on this invoice was given back.')).toBeVisible()
})

test('a cashier sells a gift card into the shift and the code opens it', async ({ page }) => {
  await venue(page)
  await page.goto('/pos/shift')
  await page.getByLabel('Cash in the drawer to start with').fill('200')
  await button(page, 'Open shift').click()
  await expect(page.getByRole('heading', { name: /Shift 1/ })).toBeVisible()

  await page.goto('/pos/till')
  await page.getByRole('link', { name: 'Gift cards' }).click()
  await page.getByLabel('Amount').fill('150')
  await page.getByRole('button', { name: /^Take AED\s150\.00$/ }).click()
  const dialog = page.getByRole('dialog')
  const code = (await dialog.getByTestId('code').innerText()).trim()
  expect(code).toMatch(/^[A-Z0-9]{4}(-[A-Z0-9]{4}){3}$/)
  await dialog.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByRole('list', { name: 'Sold lately' })).toContainText(/150\.00\sleft/)
})

test('a pass is sold and used on a bill at the till', async ({ page }) => {
  await venue(page)
  await page.goto('/pos/shift')
  await page.getByLabel('Cash in the drawer to start with').fill('200')
  await button(page, 'Open shift').click()
  await expect(page.getByRole('heading', { name: /Shift 1/ })).toBeVisible()

  await page.goto('/pos/gift-cards')
  await page.getByLabel('What is sold').selectOption('pass')
  await page.getByLabel('Price').fill('60')
  await page.getByLabel('Number of uses').fill('5')
  await page.getByRole('checkbox', { name: 'Latte' }).check()
  await page.getByRole('button', { name: /^Take AED\s60\.00$/ }).click()
  const dialog = page.getByRole('dialog')
  const code = (await dialog.getByTestId('code').innerText()).trim()
  await dialog.getByRole('button', { name: 'Done' }).click()

  await page.goto('/pos/counter')
  await menuItem(page, 'Latte').click()
  await button(page, 'Take payment').click()
  await button(page, 'Prepaid pass').click()
  await dialog.getByLabel('Pass code').fill(code)
  await dialog.getByRole('button', { name: 'Use this pass' }).click()
  await expect(page.getByRole('heading', { name: 'Paid' })).toBeVisible()
})

for (const lang of ['en', 'ar'] as const) {
  test(`till screens are accessible and fit a phone (${lang})`, async ({ page }) => {
    const { company, menu, tables } = await venue(page)
    const branchId = company.branchId
    const full = await tableOrder(page, branchId, tables.T2, [menu.items.margherita])
    await api(page.request, paymentsApi.openShift, {
      body: { drawer: 'Till 1', floatFils: 20_000 },
      branchId,
    })
    await api(page.request, paymentsApi.takeDeposit, {
      body: {
        paymentId: crypto.randomUUID(),
        method: 'cash',
        amountFils: 10_000,
        detail: 'Mariam, Saturday',
      },
      branchId,
    })
    const check = full.checks[0]?.id ?? ''
    await api(page.request, paymentsApi.startCard, {
      params: { id: check },
      body: { paymentId: crypto.randomUUID(), amountFils: 1_000 },
      branchId,
    })
    if (lang === 'ar') await useArabic(page)
    await page.setViewportSize(PHONE)
    const paths = [
      '/pos/till',
      '/pos/counter',
      `/pos/pay/${check}`,
      '/pos/shift',
      '/pos/doubts',
      '/pos/sales',
      '/pos/deposits',
      '/pos/gift-cards',
      '/money/payments',
      '/money/shifts',
      '/money/payouts',
      '/money/till',
    ]
    for (const path of paths) {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await expect(page.getByRole('status').filter({ has: page.locator('.animate-spin') })).toHaveCount(0)
      await expectGoodPage(page)
      // The page itself does not scroll sideways when a pane inside it is too wide, so the button is looked at.
      if (path === '/pos/counter') {
        const takeMoney = page.getByRole('button', { name: /^(Take payment|استلام الدفع)$/ })
        await expect(takeMoney).toBeInViewport({ ratio: 1 })
      }
    }
  })
}
