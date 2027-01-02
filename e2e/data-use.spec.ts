/** How much a till on mobile data takes from its line: to open, and for each sale. */
import { writeFileSync } from 'node:fs'
import { orderingApi, paymentsApi } from '@mubinflow/contracts'
import type { Page } from '@playwright/test'
import { api, expect, signUp, test } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

/** Counts what crosses the line, both ways, as the browser reports it. */
function meter(page: Page) {
  const pending: Promise<number>[] = []
  page.on('requestfinished', (request) => {
    pending.push(
      request
        .sizes()
        .then((s) => s.requestBodySize + s.requestHeadersSize + s.responseBodySize + s.responseHeadersSize),
    )
  })
  return {
    async take(): Promise<number> {
      await page.waitForLoadState('networkidle')
      const total = (await Promise.all(pending.splice(0))).reduce((a, b) => a + b, 0)
      return total
    },
  }
}

test('a food truck’s till stays light on mobile data', async ({ page }) => {
  const company = await signUp(page, { venueTypes: ['food_truck'] })
  const { menu } = await stockVenue(company)
  await api(page.request, paymentsApi.openShift, {
    body: { drawer: 'Truck', floatFils: 0 },
    branchId: company.branchId,
  })
  const line = meter(page)
  await page.goto('/pos/counter')
  await expect(page.getByRole('button', { name: /Latte/ }).first()).toBeVisible()
  const opening = await line.take()

  const sales: number[] = []
  for (let i = 0; i < 3; i += 1) {
    const order = await api(page.request, orderingApi.openOrder, {
      body: { channel: 'counter' },
      branchId: company.branchId,
    })
    const full = await api(page.request, orderingApi.addLines, {
      params: { id: order.id },
      body: { lines: [{ menuItemId: menu.items.latte, qty: 1_000 }], send: true },
      branchId: company.branchId,
    })
    await line.take()
    await page.goto(`/pos/pay/${full.checks[0]?.id}`)
    await page.getByRole('button', { name: 'Exact amount' }).click()
    await expect(page.getByText('Paid', { exact: false }).first()).toBeVisible()
    sales.push(await line.take())
  }
  const figures = { openingBytes: opening, saleBytes: sales }
  if (process.env.MF_LOOK) writeFileSync(`${process.env.MF_LOOK}/data-use.json`, JSON.stringify(figures))
  // A first opening of the day, and a sale after it, on a phone's data plan.
  expect(opening).toBeLessThan(2_000_000)
  expect(Math.max(...sales)).toBeLessThan(300_000)
})
