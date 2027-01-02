import { expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'

test('the owner connects a payment company with fields of its own and checks the connection', async ({
  page,
}) => {
  await signUp(page)
  await page.goto('/money/till')
  // The companies that sit beside the card one have forms of their own below, each named.
  const card = page.getByRole('form', { name: 'Online payment' })
  const company = card.getByLabel('Payment company', { exact: true })

  // Each company asks for its own things; a secret is never shown again.
  // The company itself is not asked from a test: this is what it would answer to made-up keys.
  await page.route('**/api/payments/gateway/check', (route) =>
    route.fulfill({ json: { ok: false, problem: 'keys', fields: ['secretKey'] } }),
  )
  await company.selectOption('stripe')
  await expect(card.getByText('Not yet tried with a real account')).toBeVisible()
  await card.getByLabel('Secret key').fill('pk_test_journey1234')
  await card.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('This does not look like the Secret key').first()).toBeVisible()
  await card.getByLabel('Secret key').fill('sk_test_journey1234')
  await card.getByRole('button', { name: 'Save' }).click()
  await expect(card.getByText('A key ending in 1234 is saved')).toBeVisible()
  await expect(card.getByLabel('Secret key')).toHaveValue('')
  await expect(card.getByText('enter: Webhook signing secret')).toBeVisible()
  await expect(card.getByRole('status')).toContainText('Copy again: Secret key')
  await expectGoodPage(page)

  // The practice company answers without leaving the building, and is asked as soon as it is saved.
  await page.unroute('**/api/payments/gateway/check')
  await company.selectOption('test')
  await card.getByRole('button', { name: 'Save' }).click()
  await expect(card.getByRole('status')).toHaveText('It works: the company accepts your keys.')
})

test('the payment companies in Arabic', async ({ page }) => {
  await useArabic(page)
  await signUp(page)
  await page.goto('/money/till')
  const card = page.getByRole('form', { name: 'الدفع الإلكتروني' })
  await card.getByLabel('شركة الدفع', { exact: true }).selectOption('ziina')
  await expect(card.getByLabel('رمز الربط (API token)')).toBeVisible()
  await expect(card.getByText('لم تُجرَّب بعد بحساب حقيقي')).toBeVisible()
  await expectGoodPage(page)
})
