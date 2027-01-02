import {
  catalogApi,
  channelsApi,
  floorApi,
  identityApi,
  insightsApi,
  ledgerApi,
  orderingApi,
  paymentsApi,
} from '@mubinflow/contracts'
import type { Page } from '@playwright/test'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

/** A venue with an office that has owed 840 dirhams since November. */
async function owedVenue(page: Page) {
  await signUp(page)
  await api(page.request, identityApi.updateCompany, {
    body: { name: 'Palm Kitchen', legalName: 'Palm Kitchen LLC', trn: '100000000000003', language: 'en' },
  })
  const id = crypto.randomUUID()
  await api(page.request, ledgerApi.saveHouseAccount, {
    params: { id },
    body: { name: 'Creek Offices', limitFils: 500_000, termsDays: 14 },
  })
  await api(page.request, ledgerApi.addOpeningCharge, {
    params: { id },
    body: { number: 'OLD-7', date: '2026-11-01', amountFils: 84_000 },
  })
}

test('an owner sees what is worth doing first, opens it, or leaves it until tomorrow', async ({ page }) => {
  await owedVenue(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  const three = page.getByTestId('three-things')
  await expect(three).toContainText('Creek Offices is late paying')
  await expect(three).toContainText(/AED\s840\.00 overdue/)
  await expectGoodPage(page)

  await three.getByRole('link', { name: 'Open customer accounts' }).click()
  await expect(page).toHaveURL(/\/money\/customer-accounts$/)

  await page.goto('/')
  await useArabic(page)
  await page.goto('/')
  await expect(three).toContainText('Creek Offices')
  await expectGoodPage(page)
  await three.getByRole('button', { name: 'ليس اليوم' }).click()
  await expect(three).toHaveCount(0)
})

/** A venue that has sold and been paid for one bill today. */
async function tradedVenue(page: Page): Promise<string> {
  const company = await signUp(page)
  const { menu } = await stockVenue(company)
  const branchId = company.branchId
  await api(page.request, identityApi.updateCompany, {
    body: { name: 'Palm Kitchen', legalName: 'Palm Kitchen LLC', trn: '100000000000003', language: 'en' },
  })
  await api(page.request, paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 10_000 }, branchId })
  const order = await api(page.request, orderingApi.openOrder, { body: { channel: 'counter' }, branchId })
  const full = await api(page.request, orderingApi.addLines, {
    params: { id: order.id },
    body: { lines: [{ menuItemId: menu.items.margherita, qty: 2_000 }], send: true },
    branchId,
  })
  const checkId = full.checks[0]?.id as string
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
  return branchId
}

test('a total on a report opens into the bills behind it, and a bill into what was on it', async ({
  page,
}) => {
  await tradedVenue(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/reports/days')
  await page.getByRole('button', { name: /^Net, Total/ }).click()
  const behind = page.getByRole('dialog')
  await expect(behind.getByTestId('why-total')).toContainText('Together, 1 bill')
  await expectGoodPage(page)
  await behind.getByRole('button', { name: /AED/ }).first().click()
  await expect(behind).toContainText('Margherita')

  // The profit and loss opens into the entries of the books.
  await page.goto('/money/accounts')
  await page
    .getByRole('button', { name: /^Why .* is AED/ })
    .first()
    .click()
  await expect(page.getByRole('dialog')).toContainText(/AED\s[1-9]/)

  await page.goto('/')
  await useArabic(page)
  await page.goto('/')
  await page.getByTestId('today').getByRole('button').click()
  await expect(page.getByRole('dialog').getByTestId('why-total')).toBeVisible()
  await expectGoodPage(page)
})

test('the break-even clock says where the day stands, in both languages', async ({ page }) => {
  await tradedVenue(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  const clock = page.getByTestId('clock')
  await expect(clock).toContainText('Break-even clock')
  await expectGoodPage(page)
  await useArabic(page)
  await page.goto('/')
  await expect(clock).toContainText('ساعة تغطية التكاليف')
  await expectGoodPage(page)
})

test('an owner writes down a change that will be judged a month later', async ({ page }) => {
  await tradedVenue(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/reports/changes')
  await page.getByRole('button', { name: 'Write down a change' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('What changed').fill('Open from 8')
  await dialog.getByRole('button', { name: 'Save the change' }).click()
  await expect(page.getByRole('region', { name: 'Open from 8' })).toContainText('Judged on')
  await expectGoodPage(page)
  await useArabic(page)
  await page.goto('/reports/changes')
  await expect(page.getByRole('region', { name: 'Open from 8' })).toContainText('يُقيَّم')
  await expectGoodPage(page)
})

test('an owner tries another price for a dish from tomorrow, and can stop it', async ({ page }) => {
  await tradedVenue(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/reports/trials')
  await page.getByRole('button', { name: 'Try a price' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Dish').selectOption({ label: 'Margherita' })
  await dialog.getByLabel('Price to try').fill('60')
  await dialog.getByRole('button', { name: 'Start from tomorrow' }).click()
  const trial = page.getByRole('region', { name: /Margherita/ })
  await expect(trial).toContainText('Starts tomorrow')
  await expectGoodPage(page)
  await useArabic(page)
  await page.goto('/reports/trials')
  const arabic = page.getByRole('region', { name: /مارغريتا/ })
  await expect(arabic).toContainText('تبدأ غداً')
  await expectGoodPage(page)
  await page.getByRole('button', { name: 'أوقف التجربة وارجع إلى السعر القديم' }).click()
  await expect(arabic).toContainText('أُوقفت')
})

test('an owner sees what each seat earns, table by table', async ({ page }) => {
  const branchId = await tradedVenue(page)
  await api(page.request, floorApi.quickSetup, {
    body: { areas: [{ name: 'Hall', count: 3, seats: 4 }] },
    branchId,
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/reports/seats')
  await expect(page.getByRole('table', { name: 'By table' })).toBeVisible()
  await expectGoodPage(page)
  await useArabic(page)
  await page.goto('/reports/seats')
  await expect(page.getByRole('table', { name: 'حسب الطاولة' })).toBeVisible()
  await expectGoodPage(page)
})

test('an owner writes down a match and brings in a sheet of events', async ({ page }) => {
  await tradedVenue(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/reports/town')
  await page.getByRole('button', { name: 'Write down an event' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name').fill('City derby')
  await dialog.getByRole('button', { name: 'Save the event' }).click()
  await expect(page.getByRole('heading', { name: 'City derby' })).toBeVisible()
  await expectGoodPage(page)

  await page.getByRole('button', { name: 'Bring in a sheet' }).click()
  await page
    .getByRole('dialog')
    .locator('input[type=file]')
    .setInputFiles({
      name: 'events.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('Event,Date,Type\nSpring break,22/03/2027,School holiday\n'),
    })
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Import/ })
    .click()
  await expect(page.getByRole('heading', { name: 'Spring break' })).toBeVisible()

  await useArabic(page)
  await page.goto('/reports/town')
  await expect(page.getByRole('heading', { name: 'City derby' })).toBeVisible()
  await expectGoodPage(page)
})

test('an owner notes a neighbour’s price and sees ours beside it', async ({ page }) => {
  await tradedVenue(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/reports/neighbours')
  await page.getByRole('button', { name: 'Note a price' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Our dish').selectOption({ label: 'Margherita' })
  await dialog.getByLabel('Place').fill('Napoli')
  await dialog.getByLabel('Their price').fill('30')
  await dialog.getByRole('button', { name: 'Save the price' }).click()
  await expect(page.getByRole('region', { name: 'Margherita' })).toContainText('dearer')
  await expectGoodPage(page)
  await useArabic(page)
  await page.goto('/reports/neighbours')
  await expect(page.getByRole('region', { name: 'مارغريتا' })).toContainText('أعلى')
  await expectGoodPage(page)
})

test('a driver is told what is still cooking, and a failed delivery says why', async ({ page }) => {
  const branchId = await tradedVenue(page)
  const driverId = crypto.randomUUID()
  await api(page.request, channelsApi.saveDriver, {
    params: { id: driverId },
    body: { name: 'Bilal Khan', expires: { licence: '2028-06-01', rider_permit: '2028-06-01' } },
    branchId,
  })
  const menu = await api(page.request, catalogApi.listItems)
  const order = await api(page.request, orderingApi.openOrder, {
    body: { channel: 'own_delivery', customerName: 'Noor', phone: '050 111 2222', address: 'Villa 3' },
    branchId,
  })
  await api(page.request, orderingApi.addLines, {
    params: { id: order.id },
    body: {
      lines: [{ menuItemId: menu.find((i) => i.name === 'Margherita')?.id ?? '', qty: 1_000 }],
      send: true,
    },
    branchId,
  })
  await api(page.request, channelsApi.assign, { params: { id: order.id }, body: { driverId }, branchId })

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/drivers')
  const card = page.getByRole('article').filter({ hasText: 'Villa 3' })
  await card.getByRole('button', { name: 'I have left' }).click()
  const asked = page.getByRole('dialog', { name: 'The kitchen has not finished' })
  await expect(asked).toContainText('Margherita')
  await expectGoodPage(page)
  await asked.getByRole('button', { name: 'I have the food, go' }).click()
  await card.getByRole('button', { name: 'Could not deliver' }).click()
  await page.getByRole('dialog').getByLabel('What happened').fill('Nobody answered')
  await page.getByRole('dialog').getByRole('button', { name: 'Could not deliver' }).click()
  await expect(card).toContainText('Nobody answered')
})
