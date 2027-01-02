import { expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'

test('the owner connects a payment company with fields of its own and checks the connection', async ({
  page,
}) => {
  await signUp(page)
  await page.goto('/money/till')
  // The card company's own form: the ways to pay beside it have forms of their own.
  const card = page.locator('form').filter({ has: page.getByLabel('Payment company', { exact: true }) })
  const company = card.getByLabel('Payment company', { exact: true })

  // Each company asks for its own things; a secret is never shown again.
  await company.selectOption('stripe')
  await expect(card.getByText('Not yet tried with a real account')).toBeVisible()
  await card.getByLabel('Secret key').fill('sk_test_journey1234')
  await card.getByRole('button', { name: 'Save' }).click()
  await expect(card.getByText('A key ending in 1234 is saved')).toBeVisible()
  await expect(card.getByLabel('Secret key')).toHaveValue('')
  await expect(card.getByText('enter: Webhook signing secret')).toBeVisible()
  await expectGoodPage(page)

  // The practice company answers without leaving the building.
  await company.selectOption('test')
  await card.getByRole('button', { name: 'Save' }).click()
  await card.getByRole('button', { name: 'Check connection' }).click()
  await expect(card.getByRole('status')).toHaveText('It works: the company accepts your keys.')
})

test('the payment companies in Arabic', async ({ page }) => {
  await useArabic(page)
  await signUp(page)
  await page.goto('/money/till')
  const card = page.locator('form').filter({ has: page.getByLabel('شركة الدفع', { exact: true }) })
  await card.getByLabel('شركة الدفع', { exact: true }).selectOption('ziina')
  await expect(card.getByLabel('رمز الربط (API token)')).toBeVisible()
  await expect(card.getByText('لم تُجرَّب بعد بحساب حقيقي')).toBeVisible()
  await expectGoodPage(page)
})
