import { nightlifeApi, orderingApi, paymentsApi } from '@mubinflow/contracts'
import type { Locator, Page } from '@playwright/test'
import { api, expect, signUp, test } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

/**
 * The other side of "two taps make one bill": two taps on a dish or a drink are two of them, and two people paying
 * the same amount are two payments. Only one filling-in of a form is sent once.
 */

/** A line that takes its time, so that the second tap comes while the first is still on its way. */
const slow = (page: Page) =>
  page.route('**/api/**', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 400))
    await route.continue().catch(() => undefined)
  })

const GAPS = [0, 80] as const

async function twice(target: Locator, gap: number) {
  if (gap === 0) {
    await target.evaluate((element: HTMLElement) => {
      element.click()
      element.click()
    })
  } else {
    await target.click()
    await target.page().waitForTimeout(gap)
    await target.click()
  }
}

async function venue(page: Page) {
  const company = await signUp(page, { venueTypes: ['bar'], alcoholLicensed: true })
  return { branchId: company.branchId, ...(await stockVenue(company)) }
}

/** How many portions of an order reached the server. */
const portions = async (page: Page, orderId: string, branchId: string) => {
  const order = await api(page.request, orderingApi.order, { params: { id: orderId }, branchId })
  return order.lines.reduce((sum, l) => sum + l.qty / 1_000, 0)
}

const latte = (page: Page) => page.getByRole('button', { name: /^Latte/ }).first()

for (const gap of GAPS) {
  test(`two taps on a drink at the counter are two drinks (${gap} ms)`, async ({ page }) => {
    const { branchId } = await venue(page)
    await page.goto('/pos/counter')
    await expect(latte(page)).toBeVisible()
    await slow(page)
    await twice(latte(page), gap)
    await page.getByRole('button', { name: 'Take payment' }).click()
    await expect(page).toHaveURL(/\/pos\/pay\//)
    const [order] = (await api(page.request, orderingApi.board, { branchId })).orders
    expect(await portions(page, order?.id ?? '', branchId)).toBe(2)
  })

  test(`two taps on a drink on the waiter's screen are two drinks (${gap} ms)`, async ({ page }) => {
    const { branchId, tables } = await venue(page)
    await page.setViewportSize({ width: 390, height: 844 })
    const order = await api(page.request, orderingApi.openOrder, {
      body: { channel: 'waiter', tableIds: [tables.T1 ?? ''] },
      branchId,
    })
    await page.goto(`/pos/order/${order.id}`)
    await expect(latte(page)).toBeVisible()
    await slow(page)
    await twice(latte(page), gap)
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await expect.poll(() => portions(page, order.id, branchId)).toBe(2)
  })

  test(`two taps on a drink at the bar are two drinks (${gap} ms)`, async ({ page }) => {
    const { branchId } = await venue(page)
    const tab = await api(page.request, nightlifeApi.openTab, { body: { name: 'Samir' }, branchId })
    await page.goto('/pos/bar')
    await page.getByRole('button', { name: /Samir/ }).click()
    const drink = page.getByRole('region', { name: 'Drinks' }).getByRole('button', { name: /^Latte/ })
    await expect(drink).toBeVisible()
    await slow(page)
    await twice(drink, gap)
    await expect.poll(() => portions(page, tab.orderId, branchId)).toBe(2)
    // And no third arrives late.
    await page.waitForTimeout(1_500)
    expect(await portions(page, tab.orderId, branchId)).toBe(2)
  })
}

test('two guests who pay the same amount one after the other are two payments', async ({ page }) => {
  const { branchId, menu, tables } = await venue(page)
  await api(page.request, paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 20_000 }, branchId })
  const order = await api(page.request, orderingApi.openOrder, {
    body: { channel: 'waiter', tableIds: [tables.T1 ?? ''] },
    branchId,
  })
  const full = await api(page.request, orderingApi.addLines, {
    params: { id: order.id },
    body: { lines: [{ menuItemId: menu.items.latte ?? '', qty: 2_000 }], send: true },
    branchId,
  })
  const check = full.checks[0]?.id ?? ''
  await page.goto(`/pos/pay/${check}`)
  await page.getByRole('button', { name: '1 of 2' }).click()
  const exact = page.getByRole('button', { name: 'Exact amount' })
  await exact.click()
  await expect(page.getByTestId('open')).toContainText('20.00')
  await exact.click()
  await expect(page.getByRole('heading', { name: 'Paid' })).toBeVisible()
  const view = await api(page.request, paymentsApi.check, { params: { id: check }, branchId })
  expect(view.payments.map((p) => p.amountFils)).toEqual([2_000, 2_000])
})

for (const gap of GAPS) {
  test(`two taps on "Let in" at the door are two people (${gap} ms)`, async ({ page }) => {
    const { branchId } = await signUp(page, { venueTypes: ['nightclub'], alcoholLicensed: true })
    const { businessDay } = await api(page.request, nightlifeApi.settings, { branchId })
    const { id } = await api(page.request, nightlifeApi.createEvent, {
      branchId,
      body: {
        date: businessDay,
        name: 'Tonight',
        doorsAt: '21:00',
        capacity: 50,
        entertainment: false,
        special: false,
        ticketed: false,
        coverFils: 0,
        creditFils: 0,
        feeFils: 0,
        promoFils: 0,
      },
    })
    await api(page.request, nightlifeApi.publishEvent, { params: { id }, branchId })
    await page.goto('/pos/door')
    const inside = page.locator('[data-inside]')
    await expect(inside).toHaveText('0')
    await slow(page)
    await twice(page.getByRole('button', { name: 'Let in', exact: true }).first(), gap)
    await expect(inside).toHaveText('2')
  })
}
