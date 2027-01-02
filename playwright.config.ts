import { defineConfig, devices } from '@playwright/test'
import { loadEnv } from './scripts/load-env.ts'

loadEnv()

/** The venue servers use the next two. */
const port = Number(process.env.MF_E2E_PORT ?? 4900)
const db = process.env.MF_E2E_DB ?? 'mubinflow_e2e'
const pg = process.env.MF_TEST_PG_HOST ?? 'localhost:5432'

function server(kind: 'cloud' | 'venue', port: number, db: string) {
  return {
    command: 'node apps/api/src/cli.ts reset && node apps/api/src/main.ts',
    url: `http://localhost:${port}/api/health`,
    reuseExistingServer: false,
    env: {
      MF_NODE_KIND: kind,
      MF_PORT: String(port),
      MF_WEB_DIR: 'apps/web/dist',
      MF_DATABASE_URL: `postgres://mubinflow_app:mubinflow_app@${pg}/${db}`,
      MF_ADMIN_DATABASE_URL: `postgres://mubinflow:mubinflow@${pg}/${db}`,
      MF_PUBLIC_URL: `http://localhost:${port}`,
      MF_DATA_DIR: `.data/e2e-${port}`,
      // The cloud of the tests looks after itself, as one installed with deploy/ does.
      MF_STATUS_DIR: kind === 'cloud' ? `.data/e2e-status-${port}` : '',
      MF_SCRYPT_COST: '1024',
      // The tests say which address they come from, as the one proxy of a real installation would.
      MF_PROXIES: '1',
      MF_LOG_LEVEL: 'error',
      NODE_ENV: 'test',
      // A practice model stands in for the providers: nothing is sent anywhere.
      MF_AI_PRACTICE: '1',
      MF_AI_ANTHROPIC_KEY: 'practice',
      MF_AI_MODELS: '{"anthropic":"practice"}',
      // Pictures too: nothing is sent, and this file comes back for every picture asked for.
      MF_AI_FAL_KEY: 'practice',
      MF_AI_GEMINI_KEY: 'practice',
      MF_AI_IMAGE_MODELS: '{"gemini":"practice-picture","fal":"practice/picture"}',
      MF_AI_PRACTICE_PICTURE: 'e2e/support/practice-picture.jpg',
      MF_AI_PRICES:
        '{"practice":{"input":0,"output":0},"practice-picture":{"input":0,"output":0,"image":0.04},"practice/picture":{"input":0,"output":0,"image":0.04}}',
    },
  }
}

const here = { locale: 'en-AE' }
const office = { width: 1366, height: 768 }

/** What staff and guests hold in their hands, for the journeys they walk with it. */
const MAIN_JOURNEYS = /handheld\.spec\.ts/
const handheld = (name: string, device: string) => ({
  name,
  testMatch: MAIN_JOURNEYS,
  use: { ...devices[device], ...here },
})

/**
 * Normally desktop Chrome. MF_E2E_HANDHELD=1 walks the handheld journey on an Android phone and tablet, an iPhone and an
 * iPad, as CI does. MF_E2E_WEBKIT=1 runs everything on Safari's engine, and the journey on the Apple devices, and
 * MF_E2E_DEVICES=1 the journey on the Android ones. WebKit has to be installed for the first two.
 */
function projects() {
  // Playwright's WebKit cannot watch a page that a service worker serves.
  const safari = { serviceWorkers: 'block' as const }
  const android = [handheld('android-phone', 'Pixel 7'), handheld('android-tablet', 'Galaxy Tab S9')]
  const apple = [handheld('iphone', 'iPhone 15'), handheld('ipad', 'iPad (gen 11)')].map((p) => ({
    ...p,
    use: { ...p.use, ...safari },
  }))
  if (process.env.MF_E2E_HANDHELD) return [...android, ...apple]
  if (process.env.MF_E2E_WEBKIT) {
    const desktop = { ...devices['Desktop Safari'], ...here, viewport: office, ...safari }
    return [{ name: 'safari', use: desktop }, ...apple]
  }
  if (process.env.MF_E2E_DEVICES) return android
  return [{ name: 'desktop', use: { ...devices['Desktop Chrome'], ...here, viewport: office } }]
}

/**
 * Runs the production build on a fresh database, the way a customer meets it.
 * MF_E2E_PORT lets several people or agents run at the same time.
 */
export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${port}`,
    locale: 'en-AE',
    timezoneId: 'Asia/Dubai',
    screenshot: 'only-on-failure',
    // Journeys are somebody who has read the help, so that it covers nothing and repeats no words they look for.
    // help.spec.ts starts without this.
    storageState: {
      cookies: [],
      origins: [port, port + 1, port + 2].map((p) => ({
        origin: `http://localhost:${p}`,
        localStorage: [{ name: 'mf.help', value: 'off' }],
      })),
    },
  },
  projects: projects(),
  // The cloud, and next to it fresh servers as they would stand in a venue. A server is connected only once, so each
  // journey that connects one has its own: sync the first, the team the second.
  webServer: [
    server('cloud', port, db),
    server('venue', port + 1, `${db}_venue`),
    server('venue', port + 2, `${db}_venue_team`),
  ],
})
