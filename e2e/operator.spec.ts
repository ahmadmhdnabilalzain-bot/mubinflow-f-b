import { appendFileSync, mkdirSync } from 'node:fs'
import { devicesApi, identityApi, supportAccessApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, openFromMenu, signUp, test, useArabic } from './support/fixtures.ts'
import {
  endFreeDays,
  newSeller,
  SELLER_PASSWORD,
  signInToConsole,
  watchedForTwoDays,
} from './support/seller.ts'

test.describe.configure({ timeout: 90_000 })

const business = async (seller: import('@playwright/test').Page) => {
  await seller.getByRole('link', { name: 'Our business' }).click()
  await seller.getByLabel('Name customers know').fill('MubinFlow')
  await seller.getByLabel('Legal name').fill('MubinFlow Systems LLC')
  await seller.getByLabel('Tax registration number').fill('100123456700003')
  await seller.getByLabel('Address').fill('Office 12, Business Bay')
  await seller.getByLabel('Support phone').fill('+971 4 000 0000')
  await seller.getByLabel('Hours to answer something urgent').fill('2')
  await seller.getByRole('button', { name: 'Save' }).click()
  await expect(seller.getByText('Saved').first()).toBeVisible()
}

test('a customer is signed up, takes a plan, is invoiced and pays', async ({ page, browser }) => {
  const email = await newSeller()
  const seller = await (await browser.newContext()).newPage()
  await signInToConsole(seller, email)
  await business(seller)

  const company = await signUp(page)
  const { company: about } = await api(page.request, identityApi.me)
  // The owner's side: a trial first, then the smallest plan.
  // The free days include guests, so the till offers to find one.
  await page.goto('/pos/counter')
  const findGuest = page.getByRole('button', { name: 'Find guest' })
  await expect(findGuest).toBeVisible()
  await page.goto('/')
  await openFromMenu(page, 'Settings', 'Subscription')
  await expect(page.getByText(/Free until .* No card needed\./)).toBeVisible()
  await page.getByRole('button', { name: 'Choose a plan' }).click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^Start/ })
    .click()
  await page.getByRole('button', { name: /Take this plan:\sAED\s199\.00/ }).click()
  await expect(page.getByText('Your plan is saved.').first()).toBeVisible()
  await expect(page.getByText('Urgent problems are answered within 2 hours.')).toBeVisible()
  // What the plan does not include leaves the menu, and its pages say so.
  await expect(
    page.getByRole('navigation', { name: 'Menu' }).getByRole('button', { name: 'Guests' }),
  ).toHaveCount(0)
  await page.goto('/money/bank')
  await expect(page.getByText('Your plan does not include this.')).toBeVisible()
  await page.getByRole('link', { name: 'See plans' }).click()
  await expect(page).toHaveURL(/settings\/subscription/)
  // Nor does the till look for guests.
  await page.goto('/pos/counter')
  await expect(page.getByRole('region', { name: 'This sale' })).toBeVisible()
  await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {})
  await expect(findGuest).toHaveCount(0)

  // The seller invoices and records the payment.
  await endFreeDays(company.companyId)
  await seller.goto('/operator')
  await seller.getByLabel('Find by name').fill(about.name)
  await seller.goto(`/operator/customers/${company.companyId}`)
  await expect(seller.getByRole('heading', { name: about.name, level: 1 })).toBeVisible()
  await seller.getByRole('button', { name: 'Invoice now if due' }).click()
  // The morning's round may have written it a moment before.
  await expect(seller.getByText(/Invoice \S+ written\.|Nothing is due/).first()).toBeVisible()
  await expect(seller.getByRole('row', { name: /AED 208\.95 Due/ })).toBeVisible()

  await page.goto('/settings/subscription')
  await page.getByRole('tab', { name: 'Invoices' }).click()
  const row = page.getByRole('row', { name: /AED\s208\.95/ })
  await expect(row).toContainText('Due')
  const [invoice] = await Promise.all([page.context().waitForEvent('page'), row.getByRole('link').click()])
  await expect(invoice.getByRole('heading', { name: /Tax Invoice/ })).toBeVisible()
  await expect(invoice.getByText('MubinFlow Systems LLC')).toBeVisible()
  await expect(invoice.getByText('100123456700003')).toBeVisible()
  await invoice.close()

  await seller.getByRole('link', { name: 'Invoices', exact: true }).click()
  await seller
    .getByRole('row', { name: new RegExp(about.name) })
    .first()
    .getByRole('button', { name: 'Mark paid' })
    .click()
  await seller.getByLabel('Reference').fill('TT-100')
  await seller.getByRole('dialog').getByRole('button', { name: 'Record payment' }).click()
  await expect(seller.getByRole('dialog')).toHaveCount(0)
  await page.reload()
  await page.getByRole('tab', { name: 'Invoices' }).click()
  await expect(page.getByRole('row', { name: /AED\s208\.95/ })).toContainText('Paid')
})

test('the owner lets support look, sees what was opened, takes the data and can still change their mind', async ({
  page,
  browser,
}) => {
  const email = await newSeller()
  const seller = await (await browser.newContext()).newPage()
  await signInToConsole(seller, email)
  const company = await signUp(page)

  await page.goto('/settings/subscription')
  await page.getByRole('tab', { name: 'Support access' }).click()
  await page.getByRole('button', { name: '1 hour' }).click()
  await page.getByRole('button', { name: 'Allow access' }).click()
  await expect(page.getByText(/Support can look until/)).toBeVisible()

  await seller.goto(`/operator/customers/${company.companyId}`)
  await seller.getByRole('button', { name: 'Open their account, read only' }).click()
  await expect(seller.getByText(/You are looking at .* as support\./)).toBeVisible()
  await openFromMenu(seller, 'Settings', 'People')
  await expect(seller.getByRole('row', { name: /Huda/ })).toBeVisible()
  await seller.getByRole('button', { name: 'Add person' }).click()
  await seller.getByLabel('Name', { exact: true }).fill('Intruder')
  await seller.getByLabel('PIN for tills').fill('2468')
  await seller.getByRole('button', { name: 'Save' }).click()
  await expect(seller.getByText('Support can look, and cannot change anything.').first()).toBeVisible()

  await page.reload()
  await page.getByRole('tab', { name: 'Support access' }).click()
  await expect(page.getByRole('cell', { name: 'Company and people' }).first()).toBeVisible()
  await page.getByRole('button', { name: 'End now' }).click()
  await expect(page.getByRole('button', { name: 'Allow access' })).toBeVisible()
  await seller.goto('/settings/people')
  await expect(seller).toHaveURL(/login/)

  await page.getByRole('tab', { name: 'Your data' }).click()
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('link', { name: 'Download everything' }).click(),
  ])
  expect(download.suggestedFilename()).toMatch(/^mubinflow-export-.*\.zip$/)
  await page.getByRole('button', { name: 'Close the account' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Close the account' }).click()
  await expect(page.getByText(/The account closes on/)).toBeVisible()
  await expect(page.getByText(/The account stops on/)).toBeVisible()
  await page.getByRole('button', { name: 'Keep the account' }).click()
  await expect(page.getByLabel('Last day')).toBeVisible()
})

test('the seller tells everybody about a problem, on the status page and in the product', async ({
  page,
  browser,
}) => {
  const email = await newSeller()
  const seller = await (await browser.newContext()).newPage()
  await signInToConsole(seller, email)
  await signUp(page)
  const title = `Card payments are slow ${Date.now()}`
  await seller.getByRole('link', { name: 'Messages' }).click()
  await seller.getByRole('button', { name: 'Write a message' }).first().click()
  await seller.getByLabel('Kind').selectOption('incident')
  await seller.getByLabel('Title in English').fill(title)
  await seller.getByLabel('Text in English').fill('Cash and everything else works.')
  await seller.getByLabel('Title in Arabic').fill('الدفع بالبطاقة بطيء')
  await seller.getByLabel('Text in Arabic').fill('الدفع النقدي وباقي الخدمات تعمل.')
  await seller.getByRole('button', { name: 'Publish' }).click()
  await page.goto('/')
  await expect(page.getByText(title)).toBeVisible()
  await watchedForTwoDays()
  await page.goto('/status')
  await expect(page.getByText(title)).toBeVisible()
  await expect(page.getByText('Everything works.')).toBeVisible()
  await expectGoodPage(page)
  const card = seller.locator('section', { hasText: title })
  await card.getByRole('button', { name: 'It is over' }).click()
  await expect(card.getByText('Over', { exact: true })).toBeVisible()
  await page.reload()
  // Over: gone from what is wrong now, and kept under what went wrong lately.
  const past = page.getByRole('region', { name: 'Problems of the last 30 days, now over' })
  await expect(past).toContainText(title)
  await expect(page.getByText(title)).toHaveCount(1)
  await expect(page.getByRole('list', { name: 'The last 30 days' }).getByRole('listitem')).toHaveCount(30)
  await expectGoodPage(page)
  await page.screenshot({ path: '.data/shots/status-en.png', fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: 'العربية' }).click()
  await expect(page.getByRole('heading', { name: 'مشكلات آخر 30 يوماً، وقد انتهت' })).toBeVisible()
  await expectGoodPage(page)
  await page.screenshot({ path: '.data/shots/status-ar-phone.png', fullPage: true })
  await page.getByRole('button', { name: 'English' }).click()
  await page.setViewportSize({ width: 1366, height: 768 })
})

test('the seller adds a reseller, who signs in to a console under its own name', async ({
  page,
  browser,
}) => {
  const email = await newSeller()
  await signInToConsole(page, email)
  const firm = `Gulf Tills ${Date.now()}`
  const theirs = `rami-${Date.now()}@example.com`
  await page.getByRole('link', { name: 'Resellers' }).click()
  await page.getByRole('button', { name: 'Add reseller' }).first().click()
  await page.getByLabel('Firm name').fill(firm)
  await page.getByLabel("Owner's name").fill('Rami')
  await page.getByLabel("Owner's email").fill(theirs)
  await page.getByLabel('First password').fill(SELLER_PASSWORD)
  await page.getByRole('dialog').getByRole('button', { name: 'Add reseller' }).click()
  await expect(page.getByRole('row', { name: new RegExp(firm) })).toBeVisible()
  await page
    .getByRole('row', { name: new RegExp(firm) })
    .getByRole('button', { name: 'Account' })
    .click()
  const account = page.getByRole('dialog')
  await expect(account.getByText('No share is agreed, so nothing is owed.')).toBeVisible()
  await account.getByLabel(/Share it pays/).fill('60')
  await account.getByRole('button', { name: 'Save the share' }).click()
  await expect(account.getByText('No share is agreed')).toHaveCount(0)

  const reseller = await (await browser.newContext()).newPage()
  await signInToConsole(reseller, theirs)
  await expect(reseller.getByText(firm)).toBeVisible()
  await expect(reseller.getByRole('link', { name: 'Resellers' })).toHaveCount(0)
  await expect(reseller.getByText('No customers yet')).toBeVisible()
})

for (const lang of ['en', 'ar'] as const) {
  test(`the console and the subscription pages are accessible and fit a phone (${lang})`, async ({
    page,
    browser,
  }) => {
    const email = await newSeller()
    const context = await browser.newContext()
    const seller = await context.newPage()
    await signInToConsole(seller, email)
    const company = await signUp(page)
    if (lang === 'ar') {
      await useArabic(page)
      await useArabic(seller)
    }
    const loading = lang === 'en' ? 'Loading' : 'جارٍ التحميل'
    const look = async (on: import('@playwright/test').Page, path: string) => {
      await on.goto(path)
      await expect(on.getByRole('heading', { level: 1 })).toBeVisible()
      await expect(on.getByText(loading)).toHaveCount(0)
      await expectGoodPage(on)
    }
    for (const size of [
      { width: 1366, height: 768 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(size)
      await seller.setViewportSize(size)
      for (const path of ['/settings/subscription', '/status', '/operator/login']) await look(page, path)
      for (const path of [
        '/operator',
        `/operator/customers/${company.companyId}`,
        '/operator/invoices',
        '/operator/plans',
        '/operator/messages',
        '/operator/team',
        '/operator/resellers',
        '/operator/business',
      ]) {
        await look(seller, path)
      }
    }
    // The other tabs of the subscription page.
    await page.goto('/settings/subscription')
    for (const name of lang === 'en'
      ? ['Invoices', 'Support access', 'Your data']
      : ['الفواتير', 'وصول الدعم', 'بياناتك']) {
      await page.getByRole('tab', { name }).click()
      await expect(page.getByText(loading)).toHaveCount(0)
      await expectGoodPage(page)
    }
  })
}

test('support asks to print a test page, and nothing happens until the venue allows it', async ({
  page,
  browser,
}) => {
  const email = await newSeller()
  const seller = await (await browser.newContext()).newPage()
  await signInToConsole(seller, email)
  const company = await signUp(page)
  await api(page.request, devicesApi.addPeripheral, {
    branchId: company.branchId,
    body: { kind: 'printer', name: 'Grill printer', connection: 'test' },
  })
  await api(page.request, supportAccessApi.allowSupport, { body: { hours: 1 } })

  await seller.goto(`/operator/customers/${company.companyId}`)
  await seller.getByRole('button', { name: 'Open their account, read only' }).click()
  await openFromMenu(seller, 'Settings', 'Health')
  await expectGoodPage(seller)
  await seller.getByRole('button', { name: 'Ask: Print a test page on Grill printer' }).click()
  await expect(seller.getByText('The venue has been asked.').first()).toBeVisible()

  await page.goto('/')
  const question = page.getByRole('alertdialog', { name: 'Support asks' })
  await expect(question).toContainText('asks to print a test page on Grill printer')
  await expectGoodPage(page)
  await question.getByRole('button', { name: 'Allow' }).click()
  await expect(question).toHaveCount(0)
  await expect
    .poll(async () =>
      (
        await api(page.request, devicesApi.jobs, { query: { show: 'recent' }, branchId: company.branchId })
      ).map((j) => j.title),
    )
    .toContain('Grill printer')
})

test('the console shows when this cloud’s backup last passed a restore drill', async ({ page }) => {
  // What the backup tools of this installation write (playwright.config.ts: MF_STATUS_DIR).
  const folder = `.data/e2e-status-${process.env.MF_E2E_PORT ?? '4900'}`
  mkdirSync(folder, { recursive: true })
  appendFileSync(
    `${folder}/drill.jsonl`,
    `${JSON.stringify({ id: crypto.randomUUID(), kind: 'drill', ok: true, at: new Date().toISOString() })}\n`,
  )
  await signInToConsole(page, await newSeller())
  const drills = page.getByRole('region', { name: 'Restore drills' })
  await expect(drills).toContainText('This cloud:')
  await expect(drills).toContainText('Passed')
  await expectGoodPage(page)
  await page.getByRole('button', { name: 'العربية' }).click()
  await expect(page.getByRole('region', { name: 'تمارين الاستعادة' })).toContainText('نجح')
  await expectGoodPage(page)
})
