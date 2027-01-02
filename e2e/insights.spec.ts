import {
  catalogApi,
  identityApi,
  insightsApi,
  orderingApi,
  paymentsApi,
  reservationsApi,
} from '@mubinflow/contracts'
import { businessDay } from '@mubinflow/core'
import type { Page } from '@playwright/test'
import { api, expect, expectGoodPage, openFromMenu, signUp, test, useArabic } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

/** A venue that sold a little today: one bill printed three times, then changed and paid in cash. */
async function tradingVenue(page: Page) {
  const company = await signUp(page, { alcoholLicensed: true })
  const { menu } = await stockVenue(company)
  const branchId = company.branchId
  await api(page.request, identityApi.updateCompany, {
    body: { name: 'Palm Kitchen', legalName: 'Palm Kitchen LLC', trn: '100000000000003', language: 'en' },
  })
  await api(page.request, paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 10_000 }, branchId })
  const order = await api(page.request, orderingApi.openOrder, { body: { channel: 'counter' }, branchId })
  const full = await api(page.request, orderingApi.addLines, {
    params: { id: order.id },
    body: {
      lines: [
        { menuItemId: menu.items.margherita, qty: 2_000 },
        { menuItemId: menu.items.latte, qty: 3_000 },
      ],
      send: true,
    },
    branchId,
  })
  const checkId = full.checks[0]?.id as string
  for (let i = 0; i < 3; i++) {
    await api(page.request, orderingApi.printBill, { params: { id: checkId }, branchId })
  }
  await api(page.request, orderingApi.cancelLine, {
    params: { id: full.lines.find((l) => l.name === 'Latte')?.id as string },
    body: { reason: 'Changed their mind', made: false },
    branchId,
  })
  const due = (await api(page.request, paymentsApi.check, { params: { id: checkId }, branchId })).cashDueFils
  await api(page.request, paymentsApi.pay, {
    params: { id: checkId },
    body: { paymentId: crypto.randomUUID(), method: 'cash', amountFils: due },
    branchId,
  })
  // The figures are filled in by background work.
  await expect
    .poll(async () => (await api(page.request, insightsApi.home, { query: {} })).salesFils)
    .toBeGreaterThan(0)
  return company
}

test('an owner sees the day on a phone and follows an alert to its report', async ({ page }) => {
  await tradingVenue(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Hello Huda' })).toBeVisible()
  await expect(page.getByTestId('today')).toContainText(/AED\s[1-9]/)
  await expect(page.getByTestId('profit')).toContainText('Net profit today')
  await expect(page.getByTestId('sellers')).toContainText('Margherita')
  await expectGoodPage(page)

  const attention = page.getByTestId('attention')
  await expect(attention).toContainText('cancelled after the bill was printed')
  await attention.getByRole('link', { name: /after the bill/ }).click()
  await expect(page).toHaveURL(/\/reports\/voids$/)
  await expect(page.getByRole('row', { name: /Latte.*Changed their mind.*Yes/ })).toBeVisible()
  await expectGoodPage(page)
})

test('an owner takes the days as a file and compares them on a phone', async ({ page }) => {
  await tradingVenue(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/reports/voids')
  await page.getByLabel('Report', { exact: true }).selectOption('days')
  await expect(page.getByRole('row', { name: /^Total/ })).toContainText(/\d\.\d\d/)
  await expectGoodPage(page)
  const [excel] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Excel' }).click(),
  ])
  expect(excel.suggestedFilename()).toMatch(/^days-.*\.xlsx$/)
  const [csv] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'CSV file' }).click(),
  ])
  expect(csv.suggestedFilename()).toMatch(/\.csv$/)

  await page.goto('/reports/days?from=2026-01-01&to=2026-01-31')
  await expect(page.getByLabel('From')).toHaveValue('2026-01-01')
  await expect(page.getByText('Nothing sold in this period')).toBeVisible()
  await page.goto('/reports/days')

  await page.getByLabel('Compare with').selectOption('week')
  await expect(page.getByText(/Arrows compare with/)).toBeVisible()
})

test('an owner reads profit, drinks, forecast and refunds on a phone', async ({ page }) => {
  await tradingVenue(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/reports/days')
  await page.getByLabel('Report', { exact: true }).selectOption('profit_dishes')
  await expect(page.getByText('Some dishes have no recipe')).toBeVisible()
  await page.getByLabel('Card payment fee (%)').fill('1.8')
  await page.getByRole('button', { name: 'Save rates' }).click()
  await expect(page.getByText('Rates saved').first()).toBeVisible()
  await expectGoodPage(page)

  await page.goto('/reports/items')
  await page.getByRole('button', { name: 'Food', exact: true }).click()
  await expect(page.getByRole('row', { name: /^Margherita/ })).toBeVisible()
  // The lattes were cancelled before the bill was paid, so no drink was sold.
  await page.getByRole('button', { name: 'Drinks', exact: true }).click()
  await expect(page.getByText('Nothing sold in this period')).toBeVisible()

  await page.goto('/reports/forecast')
  // Only today has been sold, and today teaches nothing until it is over.
  await expect(page.getByText('Nothing to learn from yet')).toBeVisible()
  await page.goto('/reports/refunds')
  await expect(page.getByText('No refunds in this period')).toBeVisible()
})

for (const kinds of [
  ['hours', 'items', 'methods', 'tax', 'discounts', 'forecast', 'dishes'],
  ['prep', 'what_if', 'custom', 'prime', 'actions', 'summaries'],
]) {
  test(`reports open on a phone: ${kinds.join(', ')}`, async ({ page }) => {
    await tradingVenue(page)
    await page.setViewportSize({ width: 390, height: 844 })
    for (const kind of kinds) {
      await page.goto(`/reports/${kind}`)
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Reports')
      await expectGoodPage(page)
    }
  })
}

test('an owner changes who hears about what', async ({ page }) => {
  await signUp(page)
  await page.goto('/')
  await openFromMenu(page, 'Settings', 'Alerts')
  const rule = page.getByTestId('rule-cash_short')
  await page.getByRole('button', { name: 'Work out again' }).click()
  await expect(page.getByText(/Done: 0 documents/).first()).toBeVisible()
  await page.getByLabel('How often').selectOption('day')
  await page.getByRole('button', { name: 'Send this report' }).click()
  await expect(page.getByText('Every day · Huda')).toBeVisible()
  await page.getByRole('button', { name: 'Stop' }).click()
  await expect(page.getByText('No report is sent by itself yet.')).toBeVisible()
  await rule.getByLabel('From (AED)').fill('75')
  await rule.getByRole('button', { name: 'Save rule' }).click()
  await expect(page.getByText('Saved').first()).toBeVisible()
  await page.reload()
  await expect(rule.getByLabel('From (AED)')).toHaveValue('75.00')
  await page.getByTestId('rule-low_stock').getByRole('switch').click()
  await page.getByTestId('rule-low_stock').getByRole('button', { name: 'Save rule' }).click()
  await expect(page.getByText('Saved').first()).toBeVisible()
  await expectGoodPage(page)
})

test('the dashboard, reports and alerts read right in Arabic on a phone', async ({ page }) => {
  await useArabic(page)
  await tradingVenue(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await expect(page.getByTestId('today')).toContainText('مبيعات اليوم')
  await expectGoodPage(page)
  for (const path of [
    '/reports',
    '/reports/profit_dishes',
    '/reports/voids',
    '/reports/forecast',
    '/settings/alerts',
  ]) {
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
    await expectGoodPage(page)
  }
})

test('a person chooses how alerts reach them and when to be left alone', async ({ page }) => {
  await signUp(page)
  await page.goto('/account')
  await expect(page.getByRole('heading', { name: 'Alerts on this phone or computer' })).toBeVisible()
  await expect(page.getByText(/Add to Home Screen/)).toBeVisible()
  await page.getByLabel('From').fill('23:00')
  await page.getByLabel('Until').fill('07:00')
  await page.getByRole('button', { name: 'Save quiet hours' }).click()
  await expect(page.getByText('Saved').first()).toBeVisible()
  await page.getByText('Business alerts and summaries').click()
  const drawer = page.getByTestId('choice-insights.cash_short')
  await drawer.getByRole('button', { name: 'Email' }).click()
  await expect(drawer.getByRole('button', { name: 'Email' })).toHaveAttribute('aria-pressed', 'true')
  await page.reload()
  await expect(page.getByLabel('Until')).toHaveValue('07:00')
  await page.getByText('Business alerts and summaries').click()
  await expect(drawer.getByRole('button', { name: 'Email' })).toHaveAttribute('aria-pressed', 'true')
  await page.setViewportSize({ width: 390, height: 844 })
  await expectGoodPage(page)

  await useArabic(page)
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
  await page.getByText('تنبيهات النشاط والملخصات').click()
  await expectGoodPage(page)
})

test('the kitchen is told there is not enough yet, in both languages', async ({ page }) => {
  await tradingVenue(page)
  await page.goto('/reports/dishes')
  await expect(page.getByText('Not enough yet')).toBeVisible()
  await expectGoodPage(page)
  await useArabic(page)
  await page.reload()
  await expect(page.getByText('البيانات لا تكفي بعد')).toBeVisible()
  await expectGoodPage(page)
})

test('two branches are not compared before each has traded a week', async ({ page }) => {
  await tradingVenue(page)
  await api(page.request, identityApi.createBranch, {
    body: { name: 'Mall', emirate: 'DXB', venueTypes: ['restaurant'] },
  })
  await page.goto('/reports/why_branches')
  await expect(page.getByText('Not enough yet')).toBeVisible()
  await expectGoodPage(page)
  await useArabic(page)
  await page.reload()
  await expect(page.getByText('البيانات لا تكفي بعد')).toBeVisible()
  await expectGoodPage(page)
})

test('an owner asks in words and opens the report behind the answer', async ({ page }) => {
  await tradingVenue(page)
  await page.goto('/reports/ask')
  await page.getByLabel('Your question').fill('How much were sales today?')
  await page.getByRole('button', { name: 'Ask', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'I understood:' })).toContainText('AED')
  await expectGoodPage(page)
  await page.getByLabel('Your question').fill('Is the fridge broken?')
  await page.getByRole('button', { name: 'Ask', exact: true }).click()
  await expect(page.getByText('I do not know that one yet.')).toBeVisible()
  await page.getByRole('button', { name: 'Sales yesterday' }).click()
  await page.getByRole('link', { name: 'Open the report' }).click()
  await expect(page).toHaveURL(/reports\/days\?from=/)

  await useArabic(page)
  await page.goto('/reports/ask')
  await page.getByLabel('سؤالك').fill('كم كانت المبيعات اليوم؟')
  await page.getByRole('button', { name: 'اسأل', exact: true }).click()
  await expect(page.getByText('فهمت:')).toBeVisible()
  await expectGoodPage(page)
})

test('the period stays with the reader, and last month’s profit can be seen', async ({ page }) => {
  await tradingVenue(page)
  await page.goto('/reports/days')
  await page.getByRole('button', { name: 'Last 28 days' }).click()
  await page.getByLabel('Report', { exact: true }).selectOption('voids')
  await expect(page.getByRole('button', { name: 'Last 28 days' })).toHaveAttribute('aria-pressed', 'true')
  // Nothing refunded says so, and does not claim that nothing was sold.
  await page.getByLabel('Report', { exact: true }).selectOption('refunds')
  await expect(page.getByText('No refunds in this period')).toBeVisible()

  await page.goto('/money/profit')
  await page.getByRole('button', { name: 'Last month' }).click()
  await expect(page.getByTestId('left')).toContainText('last month')
  await expectGoodPage(page)
})

test('an owner sees what was not sold, on a phone, in both languages', async ({ page }) => {
  const company = await tradingVenue(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/reports/lost')
  await expect(page.getByText('Nothing was lost that the system saw')).toBeVisible()
  await expectGoodPage(page)

  const branchId = company.branchId
  const party = await api(page.request, reservationsApi.addToWaitlist, {
    body: { partySize: 4, name: 'Guest', phone: '0501234567' },
    branchId,
  })
  await api(page.request, reservationsApi.setStatus, {
    params: { id: party.id },
    body: { action: 'cancel' },
    branchId,
  })
  const pizza = (await api(page.request, catalogApi.availability, { branchId })).items.find(
    (i) => i.name === 'Margherita',
  )
  await api(page.request, catalogApi.setAvailability, {
    body: { itemId: pizza?.itemId as string, action: 'sold_out' },
    branchId,
  })
  // Written down by background work.
  await expect
    .poll(async () => {
      const day = businessDay(new Date(), 4)
      return (await api(page.request, insightsApi.lost, { query: { from: day, to: day } })).dishes.length
    })
    .toBe(1)

  await page.reload()
  await expect(page.getByTestId('lost-totals')).toContainText('Parties who left: 1. Guests: 4')
  await expect(page.getByRole('row', { name: /Margherita/ })).toBeVisible()
  await expectGoodPage(page)
  await useArabic(page)
  await page.reload()
  await expect(page.getByTestId('lost-totals')).toContainText('المجموعات التي غادرت: 1')
  await expectGoodPage(page)
})

test('an owner tries other hours, other wages and one more branch, in both languages', async ({ page }) => {
  await tradingVenue(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/reports/plans')
  // Plans start from whole days, so a venue that opened today has nothing to try yet.
  await expect(page.getByText('Plans need sales from the last four weeks.')).toBeVisible()
  await expectGoodPage(page)
  await useArabic(page)
  await page.reload()
  await expect(page.getByText('تحتاج الخطط إلى مبيعات')).toBeVisible()
  await expectGoodPage(page)
})

test('an owner is told which branch is missing, and a venue says which branch it holds', async ({ page }) => {
  const company = await tradingVenue(page)
  await api(page.request, identityApi.createBranch, {
    body: { name: 'Downtown', emirate: 'DXB', venueTypes: ['restaurant'] },
  })
  await page.setViewportSize({ width: 390, height: 844 })
  // What the server answers is its own test, with two real servers. Here: what the screens make of it.
  let reach: object = {
    here: null,
    cloudUrl: null,
    missing: [{ branchId: company.branchId, name: 'Marina', nameAr: null, since: new Date().toISOString() }],
  }
  await page.route('**/api/insights/reach', (route) => route.fulfill({ json: reach }))
  for (const path of ['/', '/reports/days', '/reports/forecast', '/money/profit']) {
    await page.goto(path)
    await expect(page.getByTestId('missing-branches')).toContainText('Marina is not connected')
    await expectGoodPage(page)
  }
  await page.goto('/')
  await expect(page.getByTestId('profit')).not.toContainText('The whole day is counted')

  reach = { here: company.branchId, cloudUrl: 'https://cloud.example', missing: [] }
  await page.goto('/')
  await expect(page.getByTestId('one-branch')).toContainText('https://cloud.example')
  await expect(page.getByText('All branches')).toHaveCount(0)
  await useArabic(page)
  await page.reload()
  await expect(page.getByTestId('one-branch')).toContainText('هذا الخادم')
  await expectGoodPage(page)
})
