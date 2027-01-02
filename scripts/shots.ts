/**
 * Takes pictures of pages so you can look at them before calling them done.
 *   pnpm shots /settings/company /settings/people
 * Needs a fresh `pnpm build`. Signs in as the demo owner (see `pnpm seed`), or as a new company without a demo.
 * Pictures: .data/shots/<language>-<desktop|phone>-<page>.png
 */
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { chromium } from '@playwright/test'
import { loadEnv } from './load-env.ts'

loadEnv()

const paths = process.argv.slice(2)
if (paths.length === 0) throw new Error('Name at least one page, for example: pnpm shots /settings/company')
const port = process.env.MF_SHOTS_PORT ?? '4950'
const baseURL = `http://localhost:${port}`
const out = '.data/shots'
mkdirSync(out, { recursive: true })

const server = spawn('node', ['apps/api/src/main.ts'], {
  env: { ...process.env, MF_PORT: port, MF_WEB_DIR: 'apps/web/dist', MF_LOG_LEVEL: 'error' },
  stdio: 'inherit',
})
try {
  for (let i = 0; i < 50; i++) {
    if (
      await fetch(`${baseURL}/api/health`)
        .then((r) => r.ok)
        .catch(() => false)
    )
      break
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  const browser = await chromium.launch()
  const first = await browser.newContext({ baseURL })
  const demo = await first.request.post('/api/identity/login', {
    data: { email: process.env.MF_SHOTS_EMAIL ?? 'demo@example.com', password: 'demo password' },
  })
  if (!demo.ok()) {
    await first.request.post('/api/identity/sign-up', {
      data: {
        companyName: 'Palm Kitchen',
        ownerName: 'Huda',
        email: `shots-${Date.now()}@example.com`,
        password: 'correct horse battery',
        branch: {
          name: 'Marina',
          emirate: 'DXB',
          venueTypes: ['restaurant', 'lounge'],
          alcoholLicensed: true,
        },
      },
    })
  }
  const storageState = await first.storageState()
  const sizes = { desktop: { width: 1366, height: 768 }, phone: { width: 390, height: 844 } }
  await Promise.all(
    (['en', 'ar'] as const).flatMap((lang) =>
      Object.entries(sizes).map(async ([name, viewport]) => {
        const context = await browser.newContext({
          baseURL,
          storageState,
          viewport,
          timezoneId: 'Asia/Dubai',
        })
        const page = await context.newPage()
        await page.addInitScript((l) => localStorage.setItem('mf.lang', l), lang)
        for (const path of paths) {
          await page.goto(path)
          await page.waitForTimeout(700)
          // A busy machine can need longer. A page that never finishes is pictured as it is.
          await page
            .locator('.animate-spin')
            .first()
            .waitFor({ state: 'detached', timeout: 15_000 })
            .catch(() => undefined)
          await page.waitForTimeout(150)
          const file = `${out}/${lang}-${name}-${path.replace(/^\//, '').replace(/\W+/g, '-') || 'home'}.png`
          await page.screenshot({ path: file })
          process.stdout.write(`${file}\n`)
        }
      }),
    ),
  )
  await browser.close()
} finally {
  server.kill()
}
