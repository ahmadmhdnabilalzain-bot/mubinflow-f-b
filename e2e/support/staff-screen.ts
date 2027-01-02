import { identityApi } from '@mubinflow/contracts'
import type { Browser, Page } from '@playwright/test'
import { api, expect } from './fixtures.ts'

export const PHONE = { width: 390, height: 844 }

/** A person with a PIN, signed in on a newly connected screen. */
export async function staffScreen(owner: Page, browser: Browser, branchId: string) {
  for (const [name, builtinRole, pin] of [
    ['Sara', 'waiter', '2468'],
    ['Omar', 'manager', '9753'],
  ] as const) {
    await api(owner.request, identityApi.createUser, {
      body: { name, pin, language: 'en', roles: [{ branchId, builtinRole, roleId: null }] },
    })
  }
  const { pairingCode } = await api(owner.request, identityApi.createDevice, {
    body: { name: 'Floor tablet', kind: 'waiter' },
    branchId,
  })
  const page = await (await browser.newContext({ viewport: PHONE })).newPage()
  await page.goto('/device')
  await page.getByLabel('Pairing code').fill(pairingCode)
  await page.getByRole('button', { name: 'Connect' }).click()
  await page.getByRole('button', { name: 'Sara' }).click()
  await page.keyboard.type('2468')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/pos$/)
  return page
}
