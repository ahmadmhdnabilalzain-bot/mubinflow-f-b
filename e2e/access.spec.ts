import { globSync, readFileSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { expect, expectGoodPage, signUp, test } from './support/fixtures.ts'
import { newSeller, signInToConsole } from './support/seller.ts'
import { PHONE, staffScreen } from './support/staff-screen.ts'
import { stockVenue } from './support/venue.ts'

async function venue(page: Page) {
  const company = await signUp(page, { alcoholLicensed: true })
  return { company, ...(await stockVenue(company)) }
}

/** The text is twice its usual size, as somebody who sets their phone or browser that way has it. */
const bigText = (page: Page) =>
  page.addInitScript(() => {
    addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = '200%'
    })
  })

/** Moves with Tab until the wanted control has the focus, as somebody without a mouse or finger does. */
async function tabTo(page: Page, name: RegExp) {
  await expect(page.getByRole('button', { name }).first()).toBeVisible()
  for (let i = 0; i < 80; i++) {
    const found = await page.evaluate(() => {
      const el = document.activeElement
      return el?.getAttribute('aria-label') || el?.textContent?.trim() || ''
    })
    if (name.test(found)) return
    await page.keyboard.press('Tab')
  }
  throw new Error(`Tab never reached ${name}`)
}

test('a waiter reads every working screen in their own language, Urdu from right to left', async ({
  page,
  browser,
}) => {
  const { company } = await venue(page)
  const phone = await staffScreen(page, browser, company.branchId)
  const choose = (label: string, code: string) => phone.getByLabel(label).first().selectOption(code)

  await choose('Language', 'hi')
  await expect(phone.locator('html')).toHaveAttribute('lang', 'hi')
  await phone.getByRole('button', { name: /^T1/ }).click()
  await expect(phone.getByRole('searchbox')).toHaveAttribute('placeholder', 'मेन्यू में खोजें')
  await expectGoodPage(phone)
  await phone.screenshot({ path: '.data/shots/order-hi.png' })

  // The choice holds on the next screen and after loading anew.
  await phone.goto('/pos')
  await expect(phone.locator('html')).toHaveAttribute('lang', 'hi')
  await phone.getByRole('combobox').first().selectOption('ur')
  await expect(phone.locator('html')).toHaveAttribute('dir', 'rtl')
  await expectGoodPage(phone)
  await phone.screenshot({ path: '.data/shots/tables-ur.png' })
})

test('an order is taken and sent with the keyboard alone', async ({ page, browser }) => {
  const { company } = await venue(page)
  const phone = await staffScreen(page, browser, company.branchId)
  await tabTo(phone, /^T1/)
  await phone.keyboard.press('Enter')
  await tabTo(phone, /^Latte/)
  await phone.keyboard.press('Enter')
  await tabTo(phone, /^Send$/)
  await phone.keyboard.press('Enter')
  await expect(phone).toHaveURL(/\/pos$/)
  await expect(phone.getByRole('button', { name: /^T1/ })).toContainText('Ordered')

  // The kitchen's ticket is moved on without a mouse too.
  await page.goto('/pos/kitchen')
  await expect(page.getByRole('article', { name: /T1/ })).toBeVisible()
  await tabTo(page, /^Start$/)
  await page.keyboard.press('Enter')
  // The focus stays on the ticket's next step, so the cook does not tab through the screen again.
  await expect(page.getByRole('button', { name: 'Ready', exact: true })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('article', { name: /T1/ })).toHaveCount(0)
})

/** Every screen staff work on, found as the app finds them. Those that need a record to open are left to its journey. */
const WORKING = globSync('apps/web/src/pages/**/route.ts')
  .map((file) => readFileSync(file, 'utf8'))
  .filter((source) => /area: 'pos'/.test(source))
  .map((source) => /path: '([^']*)'/.exec(source)?.[1] ?? '')
  .filter((path) => !/:[a-zA-Z]+(?!\?)\b/.test(path))
  .map((path) => `/${path.replace(/\/:[a-zA-Z]+\?$/, '')}`)
  .sort()

for (const path of WORKING) {
  test(`${path} holds up with text twice as large on a phone`, async ({ page }) => {
    await bigText(page)
    await venue(page)
    await page.setViewportSize(PHONE)
    await page.goto(path)
    await page.waitForLoadState('networkidle')
    // A screen that sends the owner elsewhere is checked where it lands.
    await expectGoodPage(page)
  })
}

test('the seller sees which staff texts are machine-made and marks one a speaker has read', async ({
  page,
}) => {
  const email = await newSeller()
  await signInToConsole(page, email)
  await page.getByRole('link', { name: 'Staff texts' }).click()
  await expect(page.getByRole('status')).toContainText(/^0 of \d+ texts checked$/)
  const first = page.getByRole('row').nth(1)
  await expect(first).toContainText('Machine-made')
  await expect(first.getByRole('button', { name: 'It is right' })).toBeDisabled()
  await page.getByLabel('Checked by (the speaker’s name)').fill('A. Speaker')
  await first.getByRole('button', { name: 'It is right' }).click()
  await expect(page.getByRole('status')).toContainText(/^1 of \d+ texts checked$/)
  await page.getByLabel('Show').selectOption('all')
  await expect(page.getByText('Checked by A. Speaker')).toBeVisible()
  await expectGoodPage(page)
  await page.screenshot({ path: '.data/shots/staff-texts.png' })
})

test('a screen reader is told of a new ticket in the kitchen and of food that is ready', async ({
  page,
  browser,
}) => {
  const { company } = await venue(page)
  const phone = await staffScreen(page, browser, company.branchId)
  await page.goto('/pos/kitchen')
  await expect(page.getByText('Nothing to make')).toBeVisible()
  const heard = page.getByTestId('arrivals').first()
  await expect(heard).toHaveText('')

  await phone.getByRole('button', { name: /^T1/ }).click()
  await phone.getByRole('button', { name: /^Latte/ }).click()
  await phone.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(phone).toHaveURL(/\/pos$/)
  await expect(page.getByTestId('arrivals').filter({ hasText: 'New ticket: T1' })).toBeAttached()

  await page.getByRole('button', { name: 'Start', exact: true }).click()
  await page.getByRole('button', { name: 'Ready', exact: true }).click()
  await expect(phone.getByTestId('arrivals').filter({ hasText: 'Food ready: T1' })).toBeAttached()
})
