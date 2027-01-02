import { readFileSync, statSync } from 'node:fs'
import { expect, test } from '@playwright/test'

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
