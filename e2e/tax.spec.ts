import { identityApi, ledgerApi, taxApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { seedSales } from './support/seed.ts'

const register = (page: Parameters<typeof signUp>[0]) =>
  api(page.request, identityApi.updateCompany, {
    body: { name: 'Palm Kitchen', legalName: 'Palm Kitchen LLC', trn: '100000000000003', language: 'en' },
  })

test('an owner sets the charges, finds an invoice, prints it, refunds it and prepares the VAT return', async ({
  page,
}) => {
  const who = await signUp(page)
  await register(page)

  await page.goto('/settings/charges')
  await expect(page.getByTestId('example-bill')).toContainText('AED 100.00')
  await page.getByLabel('Fee, percent').fill('7')
  await page.getByRole('button', { name: 'Save charges' }).click()
  await expect(page.getByText('Answer the questions about the fee.')).toBeVisible()
  await page.getByLabel('Is VAT charged on the fee?').selectOption('yes')
  await page.getByRole('button', { name: 'Save charges' }).click()
  await expect(page.getByText('Saved').first()).toBeVisible()

  seedSales(who)
  await page.goto('/money/invoices')
  await expect(page.getByRole('row')).toHaveCount(4)
  await page.getByRole('row', { name: /T1/ }).getByRole('button').first().click()
  const panel = page.getByRole('dialog')
  await expect(panel.getByText('Mixed grill')).toBeVisible()

  const [sheet] = await Promise.all([
    page.waitForEvent('popup'),
    panel.getByRole('link', { name: 'Print on A4' }).click(),
  ])
  // The paper reads left to right whatever the screen's language, or its English stops move to the front.
  await expect(sheet.locator('main')).toHaveAttribute('dir', 'ltr')
  await expect(sheet.getByRole('heading', { level: 1 })).toContainText('Tax Invoice')
  await expect(sheet.getByRole('heading', { level: 1 })).toContainText('فاتورة ضريبية')
  await expect(sheet.getByText('100000000000003')).toBeVisible()
  await expect(sheet.getByText('AED 240.00')).toBeVisible()
  // What was changed on a dish is on the invoice in Arabic too.
  await expect(sheet.getByText('خبز إضافي').first()).toBeVisible()
  // The emirate by its name, in both languages, never its code.
  await expect(sheet.locator('header')).toContainText('Dubai / دبي')
  await expect(sheet.locator('header')).not.toContainText('DXB')
  await expectGoodPage(sheet)
  await sheet.close()

  await panel.getByRole('button', { name: 'Refund' }).click()
  const refund = page.getByRole('dialog', { name: /Refund invoice/ })
  await refund.getByLabel('Reason').fill('Cold food')
  await refund.getByRole('button', { name: 'Issue credit note' }).click()
  await expect(page.getByText(/Credit note .* issued/).first()).toBeVisible()
  await expect(panel.getByRole('button', { name: 'Refund' })).toHaveCount(0)
  await panel.getByRole('button', { name: 'Close' }).click()
  await expect(page.getByRole('row', { name: /T1.*Refunded/ })).toBeVisible()

  await page.goto('/money/vat')
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(new Date())
  await page.getByLabel('From').fill(`${today.slice(0, 7)}-01`)
  await page.getByLabel('To').fill(today)
  // What is not certain is a question for a tax agent, said on the screen.
  await expect(page.getByText(/Box 2, tourist refunds/)).toBeVisible()
  await expect(page.getByText(/profit margin scheme/)).toBeVisible()
  await page.getByRole('button', { name: /1b/ }).click()
  await expect(page.getByRole('dialog').getByText('Invoice').first()).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download audit file' }).click(),
  ])
  expect(download.suggestedFilename()).toMatch(/\.csv$/)

  // While another period is on its way, the return on the screen is the old one and cannot be filed by mistake.
  const file = page.getByRole('button', { name: 'Mark as filed' })
  await expect(file).toBeVisible()
  await page.route('**/tax/vat-return**', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1_500))
    await route.continue()
  })
  await page.getByLabel('From').fill(`${Number(today.slice(0, 4)) - 1}${today.slice(4, 7)}-01`)
  const old = page.locator('[inert]').filter({ has: file })
  await expect(old).toHaveCount(1)
  await expect(old).toHaveCount(0)
  await expect(file).toBeVisible()
})

test('a company invoice is made from a bill and shows on the e-invoicing page', async ({ page }) => {
  const who = await signUp(page)
  await register(page)
  seedSales(who)
  await page.goto('/money/invoices')
  await page.getByRole('row', { name: /T2/ }).getByRole('button').first().click()
  await page.getByRole('dialog').getByRole('button', { name: 'Company invoice' }).click()
  const form = page.getByRole('dialog', { name: 'Company invoice' })
  await form.getByLabel('Company name').fill('Gulf Trading LLC')
  await form.getByLabel('Tax registration number').fill('100000000000003')
  await form.getByLabel('Address').fill('Office 4, Deira')
  await form.getByLabel('Emirate of the company').selectOption('DXB')
  await form.getByRole('button', { name: 'Issue new invoice' }).click()
  await expect(page.getByText(/Invoice .* issued/).first()).toBeVisible()

  // Printed on the narrow roll from the browser, a full tax invoice keeps quantity, unit price and VAT of each line.
  await page.goto('/money/invoices')
  await page
    .getByRole('row', { name: /Gulf Trading/ })
    .getByRole('button')
    .first()
    .click()
  const [roll] = await Promise.all([
    page.waitForEvent('popup'),
    page.getByRole('dialog').getByRole('link', { name: 'Print receipt' }).click(),
  ])
  const line = roll.getByTestId('line-detail').first()
  await expect(line).toContainText('Qty')
  await expect(line).toContainText('2')
  await expect(line).toContainText('25.00')
  await expect(line).toContainText('5%')
  await expect(line).toContainText('2.38')
  await expect(line).toContainText('الكمية')
  await expectGoodPage(roll)
  await roll.close()

  await page.goto('/money/e-invoicing')
  await expect(page.getByText('Send e-invoices from')).toBeVisible()
  await page.getByLabel('Authority that issued').fill('DED')
  await page.getByLabel('Do you sell goods or services?').selectOption('S')
  await page.getByLabel('Goods or service code', { exact: true }).fill('996331')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Saved').first()).toBeVisible()
})

const PAGES = [
  '/money/invoices',
  '/settings/charges',
  '/money/vat',
  '/money/fee-statement',
  '/money/e-invoicing',
]
for (const lang of ['en', 'ar'] as const) {
  test(`tax screens are accessible and fit a phone (${lang})`, async ({ page }) => {
    test.setTimeout(90_000)
    if (lang === 'ar') await useArabic(page)
    const who = await signUp(page)
    await register(page)
    seedSales(who)
    const invoices = await api(page.request, taxApi.listInvoices, { branchId: who.branchId })
    await expect
      .poll(async () => (await api(page.request, ledgerApi.journal)).items.length)
      .toBeGreaterThan(0)
    for (const size of [
      { width: 1366, height: 768 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(size)
      for (const path of [...PAGES, `/print/invoice/${invoices.items[0]?.id}?size=80`]) {
        await page.goto(path)
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
        await expect(page.getByText(lang === 'en' ? 'Loading' : 'جارٍ التحميل')).toHaveCount(0)
        await expectGoodPage(page)
      }
    }
  })
}

test('an owner files a return and records the money that came back', async ({ page }) => {
  await signUp(page)
  await register(page)
  // Something bought last quarter, with VAT to get back.
  const now = new Date()
  const lastQuarterEnd = new Date(Date.UTC(now.getUTCFullYear(), Math.floor(now.getUTCMonth() / 3) * 3, 0))
  const accounts = await api(page.request, ledgerApi.accounts)
  await api(page.request, ledgerApi.addExpense, {
    body: {
      date: lastQuarterEnd.toISOString().slice(0, 10),
      accountId: accounts.find((a) => a.key === 'cleaning')?.id ?? '',
      grossFils: 10_500,
      vatFils: 500,
      paidFrom: 'bank',
      branchId: null,
    },
  })
  await page.goto('/money/vat')
  await page.getByRole('button', { name: 'Mark as filed' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Mark as filed' }).click()
  await page.getByRole('button', { name: 'Record the payment' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Record the payment' }).click()
  await expect(page.getByText('Given back on')).toBeVisible()
  // On paper the return says whose it is and for which days.
  await page.emulateMedia({ media: 'print' })
  // Once: the heading every screen prints makes way for the return's own.
  await expect(page.getByText('Palm Kitchen LLC').filter({ visible: true })).toHaveCount(1)
  await expect(page.getByText('TRN: 100000000000003').filter({ visible: true })).toHaveCount(1)
  await expect(page.getByText(/^Period: \d.* to /)).toBeVisible()
  await page.emulateMedia({ media: 'screen' })
  await expect(page.getByText(/^Period: /)).toBeHidden()
  // Every other screen prints the heading too.
  await page.goto('/money/invoices')
  await page.emulateMedia({ media: 'print' })
  await expect(page.getByText('Palm Kitchen LLC').filter({ visible: true })).toHaveCount(1)
  await expectGoodPage(page)
})
