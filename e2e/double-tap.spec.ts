import { floorApi, orderingApi, paymentsApi } from '@mubinflow/contracts'
import type { Locator, Page } from '@playwright/test'
import { api, expect, signUp, test } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

/** A finger that comes down twice on the same spot, whatever is there by the second time. */
async function doubleTap(page: Page, target: Locator, gap: number, slow = 150) {
  await target.scrollIntoViewIfNeeded()
  // A venue's connection on a busy night: what is sent takes a moment, so the second tap comes before the answer.
  await page.route('**/api/**', async (route) => {
    if (slow) await new Promise((resolve) => setTimeout(resolve, slow))
    await route.continue().catch(() => undefined)
  })
  const box = await target.boundingBox()
  if (!box) throw new Error('nothing to tap')
  // A finger lands where it lands: here a little above the middle.
  const at = [box.x + box.width / 2, box.y + 10] as const
  if (gap === 0) {
    // A busy tablet hands over both taps before the screen has drawn anything in between.
    await target.evaluate((element: HTMLElement) => {
      element.click()
      element.click()
    })
  } else {
    await page.mouse.click(...at)
    await page.waitForTimeout(gap)
    await page.mouse.click(...at)
  }
  // Long enough for a second sending to have arrived.
  await page.waitForTimeout(2_000)
  await page.unrouteAll({ behavior: 'wait' })
}

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name })

async function venue(page: Page) {
  const company = await signUp(page)
  return { branchId: company.branchId, ...(await stockVenue(company)) }
}
const orders = async (page: Page, branchId: string) =>
  (await api(page.request, orderingApi.board, { branchId })).orders.length

for (const gap of [0, 80, 200]) {
  test(`two taps on "Take payment" make one bill (${gap} ms)`, async ({ page }) => {
    const { branchId } = await venue(page)
    await page.goto('/pos/counter')
    await button(page, /^Latte/)
      .first()
      .click()
    await doubleTap(page, button(page, 'Take payment'), gap)
    await expect(page).toHaveURL(/\/pos\/pay\//)
    expect(await orders(page, branchId)).toBe(1)
  })

  test(`two taps on "Start the order" start one (${gap} ms)`, async ({ page }) => {
    const { branchId } = await venue(page)
    const settings = await api(page.request, orderingApi.settings, { branchId })
    await api(page.request, orderingApi.saveSettings, { body: { ...settings, curbside: true }, branchId })
    await page.goto('/pos')
    await button(page, 'Curbside').click()
    const dialog = page.getByRole('dialog', { name: 'Curbside' })
    await dialog.getByLabel('Car: plate, colour, make').fill('White Patrol 4821')
    await doubleTap(page, dialog.getByRole('button', { name: 'Start the order' }), gap)
    expect(await orders(page, branchId)).toBe(1)
  })

  test(`two taps on "Create 18 tables" make 18 (${gap} ms)`, async ({ page }) => {
    const { branchId } = await signUp(page)
    await page.goto('/floor')
    await doubleTap(page, button(page, 'Create 18 tables'), gap)
    expect(await api(page.request, floorApi.listTables, { branchId })).toHaveLength(18)
  })

  test(`two taps on "Close shift" close it and open no other (${gap} ms)`, async ({ page }) => {
    const { branchId } = await venue(page)
    await api(page.request, paymentsApi.openShift, {
      body: { drawer: 'Till 1', floatFils: 20_000 },
      branchId,
    })
    await page.goto('/pos/shift')
    await button(page, 'Close shift').click()
    await page.getByLabel('How many of 200.00').fill('1')
    await button(page, 'I have counted').click()
    await expect(page.getByLabel('Move to the safe')).toBeVisible()
    // A quick server is the danger here: the next screen is already there when the finger comes down again.
    await doubleTap(page, button(page, 'Close shift'), gap, 0)
    expect((await api(page.request, paymentsApi.till, { branchId })).shift).toBeNull()
  })
}
