import type { Page } from '@playwright/test'
import { buildApp } from '../../apps/api/src/app.ts'
import { createFirstOwner } from '../../apps/api/src/modules/operator/index.ts'
import { loadConfig } from '../../apps/api/src/platform/config.ts'
import { totpCode } from '../../apps/api/src/platform/crypto.ts'
import { withSystem } from '../../apps/api/src/platform/db.ts'
import { endFreeDays as endFreeDaysIn } from '../../apps/api/test/billing-fixture.ts'
import { expect } from './fixtures.ts'

const url = `postgres://mubinflow_app:mubinflow_app@${process.env.MF_TEST_PG_HOST ?? 'localhost:5432'}/${process.env.MF_E2E_DB ?? 'mubinflow_e2e'}`
export const SELLER_PASSWORD = 'seller console password'

async function inDatabase<T>(work: (app: Awaited<ReturnType<typeof buildApp>>) => Promise<T>): Promise<T> {
  const app = await buildApp(loadConfig({ ...process.env, MF_DATABASE_URL: url, MF_LOG_LEVEL: 'silent' }))
  try {
    return await work(app)
  } finally {
    await app.close()
  }
}

/** An owner of the seller's console, as the command line makes one. */
export async function newSeller(): Promise<string> {
  const email = `seller-${crypto.randomUUID().slice(0, 13)}@example.com`
  await inDatabase((app) =>
    createFirstOwner(app.services, { email, name: 'Mariam', password: SELLER_PASSWORD }),
  )
  return email
}

/** Signs in to the console for the first time, setting up two-step sign-in from what the page shows. */
export async function signInToConsole(page: Page, email: string) {
  await page.goto('/operator/login')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(SELLER_PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  const secret = (await page.getByTestId('totp-secret').innerText()).trim()
  await page.getByLabel('Code from your phone').fill(totpCode(secret, new Date()))
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Customers', level: 1 })).toBeVisible()
}

export async function endFreeDays(companyId: string) {
  await inDatabase((app) => endFreeDaysIn(app.services, companyId))
}

/** As if this server had been running, and been watched, for the last two days. */
export async function watchedForTwoDays(): Promise<void> {
  const now = Math.floor(Date.now() / 60_000) * 60_000
  const minutes = Array.from({ length: 2 * 24 * 60 }, (_, i) => ({
    minute: new Date(now - i * 60_000).toISOString(),
  }))
  await inDatabase((app) =>
    withSystem(app.services.db, async (tx) => {
      await tx
        .insertInto('upkeep.beat')
        .values(minutes)
        .onConflict((c) => c.doNothing())
        .execute()
    }),
  )
}
