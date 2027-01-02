import { readFileSync, statSync } from 'node:fs'
import { floorApi } from '@mubinflow/contracts'
import { api, expect, signUp, test } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

/**
 * What a guest's phone fetches before it can show the menu, as packed for https. At a table on a slow line every ten
 * kilobytes is a tenth of a second or so: what is not needed to read the menu belongs in pages/guest/order/screens.tsx.
 */
const ALLOWED_BYTES = 88_000

test('the guest page stays light', () => {
  const page = readFileSync('apps/web/dist/guest.html', 'utf8')
  const files = [...page.matchAll(/(?:src|href)="(\/assets\/[^"]+\.(?:js|css))"/g)].map((m) => m[1])
  expect(files.length).toBeGreaterThan(1)
  const bytes = files.reduce((sum, file) => sum + statSync(`apps/web/dist${file}.br`).size, 0)
  expect(bytes, files.join(' ')).toBeLessThan(ALLOWED_BYTES)
})

// The script in the page starts the visit before the app has arrived; the app must use that answer, not ask again.
test('scanning a table card asks for the visit and the menu once each', async ({ page }) => {
  const company = await signUp(page)
  const { tables } = await stockVenue(company)
  const cards = await api(page.request, floorApi.qrCards, { branchId: company.branchId })
  const address = new URL(cards.find((c) => c.tableId === tables.T1)?.url ?? '').pathname
  const asked: string[] = []
  page.on('request', (request) => asked.push(`${request.method()} ${new URL(request.url()).pathname}`))
  await page.goto(address)
  await expect(page.getByRole('heading', { level: 2 }).first()).toBeVisible()
  for (const call of ['POST /api/guest/scan', 'GET /api/guest/menu', 'GET /api/guest/state']) {
    expect(
      asked.filter((a) => a === call),
      call,
    ).toHaveLength(1)
  }
})
