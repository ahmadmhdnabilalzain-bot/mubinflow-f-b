/**
 * How long a person on a slow phone waits. Needs a fresh `pnpm build` and the demo restaurant (`pnpm seed`).
 *   node scripts/web-speed.ts [--runs 5] [--kbit 1600] [--latency 400]
 * The line and the processor are slowed down in the browser: 400 ms there and back, 1.6 Mbit/s down, 750 kbit/s up,
 * processor four times slower. Every run is a phone that has never seen the page. --kbit and --latency set another
 * line, the same both ways down to half upwards. The guest's runs go on to order a dish and time "send" to "received".
 */
import { spawn } from 'node:child_process'
import { statSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { chromium, type Page } from '@playwright/test'
import { createDatabase, withSystem } from '../apps/api/src/platform/db.ts'
import { loadEnv } from './load-env.ts'

loadEnv()

const { values } = parseArgs({
  options: {
    runs: { type: 'string', default: '5' },
    kbit: { type: 'string' },
    latency: { type: 'string', default: '400' },
  },
})
const runs = Number(values.runs)
const port = Number(process.env.MF_SHOTS_PORT ?? '4950')
const baseURL = `http://localhost:${port}`
const LINE = {
  latency: Number(values.latency),
  download: (Number(values.kbit ?? 1_600) * 1_000) / 8,
  upload: (Number(values.kbit ?? 750) * 1_000) / 8,
  cpu: 4,
}

const server = spawn('node', ['apps/api/src/main.ts'], {
  env: { ...process.env, MF_PORT: String(port), MF_WEB_DIR: 'apps/web/dist', MF_LOG_LEVEL: 'error' },
  stdio: 'inherit',
})

async function tableAddress(): Promise<string> {
  const { db } = createDatabase(process.env.MF_DATABASE_URL ?? '', 1)
  const table = await withSystem(db, (tx) =>
    tx.selectFrom('floor.diningTable').select('qrToken').orderBy('name').limit(1).executeTakeFirst(),
  )
  await db.destroy()
  if (!table) throw new Error('No table found. Run `pnpm seed` first.')
  return `/t/${table.qrToken}`
}

async function slow(page: Page) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Network.enable')
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: LINE.latency,
    downloadThroughput: LINE.download,
    uploadThroughput: LINE.upload,
  })
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: LINE.cpu })
}

/** Puts the first dish that needs no choosing into the basket and sends it. Returns send to "received" in ms. */
async function order(page: Page): Promise<number> {
  const dishes = page.locator('main section button')
  for (let i = 0; i < (await dishes.count()); i++) {
    await dishes.nth(i).click()
    const add = page.getByRole('dialog').getByRole('button', { name: /^Add/ })
    await add.waitFor({ timeout: 60_000 })
    if (await add.isEnabled()) {
      await add.click()
      break
    }
    await page.keyboard.press('Escape')
  }
  await page.getByRole('button', { name: /^See your order/ }).click()
  const send = page.getByRole('dialog').getByRole('button', { name: /^Send to the kitchen/ })
  await send.waitFor({ timeout: 60_000 })
  const from = await page.evaluate(() => performance.now())
  await send.click()
  const shown = await page.waitForFunction(
    () => (/Sent\. Order \d+/.test(document.body.textContent ?? '') ? performance.now() : false),
    undefined,
    { polling: 'raf', timeout: 60_000 },
  )
  return Math.round(Number(await shown.jsonValue()) - from)
}

const median = (all: number[]) => all.toSorted((a, b) => a - b)[Math.floor(all.length / 2)] ?? 0

try {
  for (let i = 0; i < 100; i++) {
    const up = await fetch(`${baseURL}/api/health`).then(
      (r) => r.ok,
      () => false,
    )
    if (up) break
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  const browser = await chromium.launch()
  const pages = [
    { name: 'Guest scans a table code and sees the menu', path: await tableAddress(), shows: 'main h2' },
    { name: 'Owner opens the sign-in page', path: '/login', shows: 'form' },
  ]
  for (const { name, path, shows } of pages) {
    const times: number[] = []
    const orders: number[] = []
    let bytes = 0
    for (let run = 0; run < runs; run++) {
      const context = await browser.newContext({ baseURL, viewport: { width: 360, height: 740 } })
      const page = await context.newPage()
      bytes = 0
      page.on('requestfinished', async (request) => {
        const sizes = await request.sizes().catch(() => null)
        if (sizes) bytes += sizes.responseBodySize + sizes.responseHeadersSize
      })
      await slow(page)
      await page.goto(path, { waitUntil: 'commit' })
      // Looked at on every frame, by the page's own clock: waiting for a locator only looks every half second.
      const shown = await page.waitForFunction(
        (selector) => (document.querySelector(selector)?.checkVisibility() ? performance.now() : false),
        shows,
        { polling: 'raf', timeout: 60_000 },
      )
      times.push(Math.round(Number(await shown.jsonValue())))
      // Counted up to the menu: ordering fetches the rest.
      const toMenu = bytes
      if (path.startsWith('/t/')) orders.push(await order(page))
      bytes = toMenu
      await context.close()
    }
    process.stdout.write(
      `${name} (${path.replace(/\/t\/.*/, '/t/<code>')}): median ${median(times)} ms, worst ${Math.max(...times)} ms, ${Math.round(bytes / 1024)} kB received\n`,
    )
    if (orders.length > 0) {
      process.stdout.write(
        `  "Send to the kitchen" to "received": median ${median(orders)} ms, worst ${Math.max(...orders)} ms\n`,
      )
    }
  }
  await browser.close()
  const size = (file: string) => statSync(file).size
  process.stdout.write(`built: ${size('apps/web/dist/index.html')} byte index.html\n`)
} finally {
  server.kill()
}
