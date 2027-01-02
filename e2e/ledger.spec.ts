import { identityApi, ledgerApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { seedSales } from './support/seed.ts'

const ready = async (page: Parameters<typeof signUp>[0]) => {
  const who = await signUp(page)
  await api(page.request, identityApi.updateCompany, {
    body: { name: 'Palm Kitchen', legalName: 'Palm Kitchen LLC', trn: '100000000000003', language: 'en' },
  })
  seedSales(who)
  await expect
    .poll(async () => (await api(page.request, ledgerApi.journal)).items.length)
    .toBeGreaterThanOrEqual(7)
  return who
}

test('an owner sees the profit, records an expense and pays a supplier', async ({ page }) => {
  await ready(page)
  await page.goto('/money/profit')
  await expect(page.getByTestId('left')).toContainText('You are')
  await page.getByRole('button', { name: /^Sales/ }).click()
  await expect(
    page
      .getByRole('dialog')
      .getByText(/^Sale /)
      .first(),
  ).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()

  await page.goto('/money/expenses')
  await page.getByRole('button', { name: 'Add expense' }).click()
  const panel = page.getByRole('dialog')
  await panel.getByLabel('Amount paid').fill('105')
  await panel.getByLabel('What was it for').selectOption({ label: 'Repairs and maintenance' })
  await panel.getByLabel('I have a tax invoice').click()
  await expect(panel.getByLabel('VAT on the invoice')).toHaveValue('5.00')
  await panel.getByRole('button', { name: 'Record expense' }).click()
  await expect(page.getByRole('row', { name: /Repairs.*105\.00/ })).toBeVisible()

  await page.goto('/money/pay-suppliers')
  await page.getByLabel(/GF-104/).click()
  await page.getByRole('button', { name: 'Pay selected' }).click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Record payment of AED 210\.00/ })
    .click()
  const [voucher] = await Promise.all([
    page.waitForEvent('popup'),
    page.getByRole('link', { name: 'Print voucher' }).click(),
  ])
  await expect(voucher.getByRole('heading', { name: 'Payment voucher' })).toBeVisible()
  await expectGoodPage(voucher)
  await voucher.close()
  await expect(page.getByText('Nothing to pay')).toBeVisible()
})

test('a bank statement is imported and matched, rent is added and cash flow warns', async ({ page }) => {
  await ready(page)
  await page.goto('/money/bank')
  const csv = 'Date,Description,Debit,Credit\n02/01/2027,Bank charges,25.00,\n'
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'statement.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  await page.getByRole('button', { name: 'Add 1 line' }).click()
  await expect(page.getByText('Bank charges')).toBeVisible()
  await page.getByRole('button', { name: 'Record it' }).click()
  await page.getByLabel('What was it paid for?').selectOption({ label: 'Card and payment fees' })
  await page.getByRole('button', { name: 'Record and match' }).click()
  await expect(page.getByText('Matched', { exact: true })).toBeVisible()

  await page.goto('/money/expenses')
  await page.getByRole('tab', { name: 'Rent and repeating costs' }).click()
  await page.getByRole('button', { name: 'Add repeating cost' }).click()
  const panel = page.getByRole('dialog')
  await panel.getByLabel('Name').fill('Marina rent')
  await panel.getByLabel('What was it for').selectOption({ label: 'Rent' })
  await panel.getByLabel('Total for the whole term').fill('120000')
  await panel.getByLabel('How is it paid?').selectOption('4')
  await panel.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('row', { name: /Marina rent.*10,000\.00/ })).toBeVisible()

  await page.goto('/money/cash-flow')
  await expect(page.getByRole('alert')).toContainText('your money goes below')
  await page.getByLabel('A change').selectOption('in')
  await page.getByLabel('Amount').fill('500000')
  await page.getByRole('button', { name: 'Show the effect' }).click()
  await expect(page.getByRole('alert')).toHaveCount(0)

  await page.goto('/money/accounts')
  await expect(page.getByText('Rent', { exact: true })).toBeVisible()
  await page.getByRole('tab', { name: 'Trial balance' }).click()
  await expect(page.getByRole('table', { name: 'Trial balance' })).toBeVisible()
})

const PAGES = [
  '/money/profit',
  '/money/cash-flow',
  '/money/expenses',
  '/money/pay-suppliers',
  '/money/bank',
  '/money/budget',
  '/money/accounts',
]
for (const lang of ['en', 'ar'] as const) {
  test(`money screens are accessible and fit a phone (${lang})`, async ({ page }) => {
    test.setTimeout(90_000)
    if (lang === 'ar') await useArabic(page)
    await ready(page)
    for (const size of [
      { width: 1366, height: 768 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(size)
      for (const path of PAGES) {
        await page.goto(path)
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
        await expect(page.getByText(lang === 'en' ? 'Loading' : 'جارٍ التحميل')).toHaveCount(0)
        await expectGoodPage(page)
      }
    }
  })
}
