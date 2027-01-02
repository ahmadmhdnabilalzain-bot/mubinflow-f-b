import { identityApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

test('a waiter asks, the manager approves from their own screen, and the dish is cancelled', async ({
  page,
  browser,
}) => {
  const company = await signUp(page)
  await stockVenue(company)
  await api(page.request, identityApi.createUser, {
    body: {
      name: 'Sara',
      pin: '2468',
      language: 'en',
      roles: [{ branchId: company.branchId, builtinRole: 'waiter', roleId: null }],
    },
  })
  const { pairingCode } = await api(page.request, identityApi.createDevice, {
    body: { name: 'Floor tablet', kind: 'waiter' },
    branchId: company.branchId,
  })
  const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  await phone.goto('/device')
  await phone.getByLabel('Pairing code').fill(pairingCode)
  await phone.getByRole('button', { name: 'Connect' }).click()
  await phone.getByRole('button', { name: 'Sara' }).click()
  await phone.keyboard.type('2468')
  await phone.keyboard.press('Enter')
  await expect(phone).toHaveURL(/\/pos$/)

  await phone.getByRole('button', { name: /^T1/ }).click()
  await phone.getByRole('button', { name: /^Latte/ }).click()
  await phone.getByRole('button', { name: 'Send', exact: true }).click()
  await phone.getByRole('button', { name: /^T1/ }).click()
  await phone.getByRole('button', { name: /^Order \(/ }).click()
  await phone.getByRole('complementary').getByRole('button', { name: /Latte/ }).click()
  const line = phone.getByRole('dialog', { name: /Latte/ })
  await line.getByRole('button', { name: 'Guest changed their mind' }).click()
  await line.getByRole('button', { name: 'No, not started' }).click()
  await line.getByRole('button', { name: 'Cancel item' }).last().click()
  const approval = phone.getByRole('dialog', { name: /approv/i })
  // A venue server with its line down cannot reach a manager who is away: it says so and offers no button.
  const down = {
    state: 'live',
    online: false,
    unsent: 1,
    lastSeenAt: null,
    copied: null,
    lastError: null,
    isVenueServer: true,
    canLink: false,
    forgotten: false,
  }
  await phone.route('**/api/sync/link', (route) => route.fulfill({ json: down }))
  await phone.goto('/pos')
  await phone.getByRole('button', { name: /^T1/ }).click()
  await phone.getByRole('button', { name: /^Order \(/ }).click()
  await phone.getByRole('complementary').getByRole('button', { name: /Latte/ }).click()
  await line.getByRole('button', { name: 'Guest changed their mind' }).click()
  await line.getByRole('button', { name: 'No, not started' }).click()
  await line.getByRole('button', { name: 'Cancel item' }).last().click()
  await expect(approval.getByText('The line to the internet is down', { exact: false })).toBeVisible()
  await expect(approval.getByRole('button', { name: 'Ask a manager on their phone' })).toHaveCount(0)
  await phone.unroute('**/api/sync/link')
  await phone.goto('/pos')
  await phone.getByRole('button', { name: /^T1/ }).click()
  await phone.getByRole('button', { name: /^Order \(/ }).click()
  await phone.getByRole('complementary').getByRole('button', { name: /Latte/ }).click()
  await line.getByRole('button', { name: 'Guest changed their mind' }).click()
  await line.getByRole('button', { name: 'No, not started' }).click()
  await line.getByRole('button', { name: 'Cancel item' }).last().click()
  await approval.getByRole('button', { name: 'Ask a manager on their phone' }).click()
  await expect(approval.getByRole('status')).toContainText('Waiting')
  await expectGoodPage(phone)

  await page.goto('/approvals')
  await expect(page.getByText('Cancel items already sent to the kitchen')).toBeVisible()
  await expect(page.getByText(/Sara/)).toBeVisible()
  // What is being agreed to comes from the request itself, not from the asker's words.
  await expect(page.getByText(/Guest changed their mind/)).toBeVisible()
  await page.screenshot({ path: '.data/shots/approval-figures.png' })
  await expectGoodPage(page)
  await page.getByRole('button', { name: 'Approve' }).click()
  await expect(page.getByText('Nothing is waiting')).toBeVisible()

  await expect(phone.getByRole('complementary')).toContainText('Cancelled: Guest changed their mind')
})

test('the approvals page reads in Arabic', async ({ page }) => {
  await signUp(page)
  await useArabic(page)
  await page.goto('/approvals')
  await expect(page.getByRole('heading', { name: 'الموافقات' })).toBeVisible()
  await expectGoodPage(page)
})
