import { complianceApi, identityApi, ledgerApi } from '@mubinflow/contracts'
import { localDate } from '@mubinflow/core'
import { api, expect, expectGoodPage, openFromMenu, signUp, test, useArabic } from './support/fixtures.ts'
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
  // Money going out is never taken for a payout.
  await expect(page.getByText(/Is this a payout/)).toHaveCount(0)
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

  // A cost paid from the bank that no statement shows yet is listed by name.
  const accounts = await api(page.request, ledgerApi.accounts)
  await api(page.request, ledgerApi.addExpense, {
    body: {
      date: localDate(new Date()),
      accountId: accounts.find((a) => a.key === 'rent')?.id ?? '',
      grossFils: 900,
      paidFrom: 'bank',
      branchId: null,
    },
  })
  await page.goto('/money/bank')
  await expect(page.getByRole('heading', { name: 'In the books, not on the bank statement' })).toBeVisible()

  // The month end asks about costs not billed yet; answering books them.
  await page.goto('/money/month-end')
  await page.getByRole('button', { name: 'Yes, book them' }).click()
  const costs = page.getByRole('dialog')
  await costs.getByLabel('Kind of cost').selectOption({ label: 'Rent' })
  await costs.getByLabel('Amount without VAT').fill('100')
  await costs.getByLabel('What is it for?').fill('Rent not billed')
  await costs.getByRole('button', { name: 'Book these costs' }).click()
  await expect(page.getByRole('button', { name: 'Take them back' })).toBeVisible()
  // Booked wrongly: all of it comes off again, and the question is asked anew.
  await page.getByRole('button', { name: 'Take them back' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Take them back' }).click()
  await expect(page.getByRole('button', { name: 'Yes, book them' })).toBeVisible()

  // Reversing the entry that the statement line is matched to says so, and frees the line.
  await page.goto('/money/accounts')
  await page.getByRole('tab', { name: 'Journal' }).click()
  await page
    .getByRole('row', { name: /Bank charges/ })
    .first()
    .click()
  await page.getByRole('dialog').first().getByRole('button', { name: 'Reverse this entry' }).click()
  const ask = page.getByRole('dialog').filter({ has: page.getByLabel('Date of the reversal') })
  await expect(ask.getByText(/matched to a line of the bank statement/)).toBeVisible()
  await ask.getByRole('button', { name: 'Reverse this entry' }).click()
  await page.goto('/money/bank')
  await expect(page.getByText('Matched', { exact: true })).toHaveCount(0)

  await page.goto('/money/accounts')
  await expect(page.getByText('Rent', { exact: true })).toBeVisible()
  await page.getByRole('tab', { name: 'Trial balance' }).click()
  await expect(page.getByRole('table', { name: 'Trial balance' })).toBeVisible()
})

test('equipment is bought and sold, a loan is paid, and the month is checked', async ({ page }) => {
  await ready(page)
  await page.goto('/money/expenses')
  await page.getByRole('tab', { name: 'Equipment' }).click()
  await page.getByRole('button', { name: 'Add equipment' }).click()
  let panel = page.getByRole('dialog')
  await panel.getByLabel('What is it?').fill('Pizza oven')
  await panel.getByLabel('Price, VAT included').fill('21000')
  await panel.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('row', { name: /Pizza oven.*19,666\.66/ })).toBeVisible()
  await page.getByRole('button', { name: 'Sell or remove' }).click()
  panel = page.getByRole('dialog')
  await panel.getByLabel('Sale price, VAT included').fill('10500')
  await panel.getByLabel('Buyer', { exact: true }).fill('Second Hand Kitchens')
  await panel.getByRole('button', { name: 'Record the sale' }).click()
  await page.getByRole('link', { name: 'Invoice', exact: true }).click()
  await expect(page.getByRole('heading', { name: /Tax invoice/ })).toBeVisible()
  await expect(page.getByText('FA-000001')).toBeVisible()
  await expectGoodPage(page)

  await page.goto('/money/expenses')
  await page.getByRole('tab', { name: 'Loans' }).click()
  await page.getByRole('button', { name: 'Add a loan' }).click()
  panel = page.getByRole('dialog')
  await panel.getByLabel('Lender').fill('Creek Bank')
  await panel.getByLabel('Amount received').fill('12000')
  await panel.getByLabel('First payment on').fill('2027-02-01')
  await panel.getByRole('button', { name: 'Save' }).click()
  await page.getByRole('button', { name: 'Record next payment' }).click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Record payment of AED\s1,000\.00/ })
    .click()
  await expect(page.getByText(/11,000\.00 left of/)).toBeVisible()

  await openFromMenu(page, 'Money', 'Month end')
  await page.getByLabel('Month').fill('2027-01')
  await expect(page.getByText('Bank statement imported')).toBeVisible()
  await page.getByRole('link', { name: 'Report for the accountant' }).click()
  await expect(page.getByRole('table', { name: 'Trial balance' })).toBeVisible()
  await expectGoodPage(page)
})

test('a company pays later: an old invoice, a reminder, the money and the statement', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await ready(page)
  await page.goto('/money/customer-accounts')
  await page.getByRole('button', { name: 'Add account' }).click()
  let panel = page.getByRole('dialog')
  await panel.getByLabel('Name', { exact: true }).fill('Creek Offices')
  await panel.getByLabel('Most they may owe').fill('5000')
  await panel.getByRole('button', { name: 'Save' }).click()
  await page.getByRole('button', { name: 'Creek Offices' }).click()
  await page.getByRole('button', { name: 'Add an older invoice' }).click()
  panel = page.getByRole('dialog', { name: 'Add an older invoice' })
  await panel.getByLabel('Invoice').fill('OLD-7')
  await panel.getByLabel('Date').fill('2026-11-01')
  await panel.getByLabel('Still to pay').fill('840')
  await panel.getByRole('button', { name: 'Save' }).click()
  const account = page.getByRole('dialog', { name: 'Creek Offices' })
  await expect(account.getByText(/840\.00 is overdue/)).toBeVisible()
  await account.getByRole('button', { name: 'Copy the reminder' }).click()
  await expect(account.getByText(/Last reminded/)).toBeVisible()
  await account.getByRole('link', { name: 'Statement' }).click()
  await expect(page.getByRole('heading', { name: 'Statement of account' })).toBeVisible()
  await expect(page.getByRole('cell', { name: /OLD-7/ })).toBeVisible()
  await expectGoodPage(page)

  await page.goto('/money/customer-accounts')
  await page.getByRole('button', { name: 'Creek Offices' }).click()
  await page.getByRole('button', { name: 'Money received' }).click()
  await page.getByRole('button', { name: /Record AED\s840\.00 received/ }).click()
  await expect(page.getByText('Nothing unpaid')).toBeVisible()
})

test('an account pays what it owes at the till', async ({ page }) => {
  await ready(page)
  const id = crypto.randomUUID()
  await api(page.request, ledgerApi.saveHouseAccount, {
    params: { id },
    body: { name: 'Creek Offices', limitFils: null },
  })
  await api(page.request, ledgerApi.addOpeningCharge, {
    params: { id },
    body: { number: 'OLD-1', date: '2026-12-01', amountFils: 84_000 },
  })
  await page.goto('/pos/accounts')
  await page.getByRole('button', { name: /Creek Offices/ }).click()
  await page.getByRole('button', { name: /^Bank transfer:\sAED\s840\.00/ }).click()
  await expect(page.getByRole('button', { name: /Creek Offices.*Owes nothing/ })).toBeVisible()
})

const PAGES = [
  '/pos/accounts',
  '/money/customer-accounts',
  '/money/month-end',
  '/money/profit',
  '/money/cash-flow',
  '/money/expenses',
  '/money/pay-suppliers',
  '/money/bank',
  '/money/budget',
  '/money/accounts',
  '/money/vat',
  '/print/bank-report',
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

test('the budget says that its sales row holds the service charge', async ({ page }) => {
  await signUp(page)
  await page.goto('/money/budget')
  // Reports call the smaller figure without it "net sales": one word must not mean both.
  await expect(page.getByText('Sales and service charge').first()).toBeVisible()
})

test('the owner hears of a cheque that will bounce, checks the VAT and prints a report for the bank', async ({
  page,
}) => {
  await signUp(page)
  await api(page.request, identityApi.updateCompany, {
    body: { name: 'Palm Kitchen', legalName: 'Palm Kitchen LLC', trn: '100000000000003', language: 'en' },
  })
  const accounts = await api(page.request, ledgerApi.accounts)
  const inAWeek = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10)
  await api(page.request, ledgerApi.addRecurring, {
    body: {
      name: 'Landlord',
      accountId: accounts.find((a) => a.key === 'rent')?.id ?? '',
      branchId: null,
      totalFils: 1_200_000,
      startsOn: inAWeek,
      months: 12,
      payments: [{ date: inAWeek, amountFils: 1_200_000, number: '000123' }],
    },
  })
  await page.goto('/money/cash-flow')
  await expect(page.getByText(/The cheque to Landlord for .* will not be covered\./)).toBeVisible()

  await page.goto('/money/vat')
  // The records of a period with an undecided refund claim are kept two years longer.
  const until = page.getByText(/keep this period’s records until/)
  const before = await until.textContent()
  await page.getByLabel('A refund claim for this period is still undecided').click()
  await expect(until).not.toHaveText(before ?? '')
  await expect(page.getByText(/Nothing to put right/)).toBeVisible()

  await page.goto('/money/month-end')
  await page.getByRole('link', { name: 'Report for a bank' }).click()
  await expect(page.getByRole('heading', { name: 'Report for a bank or investor' })).toBeVisible()
  await expect(page.getByText(/They are not audited\./)).toBeVisible()
})

test('last year is closed on its own page, and the new one starts at nothing', async ({ page }) => {
  await signUp(page)
  const accounts = await api(page.request, ledgerApi.accounts)
  const lastYear = new Date().getUTCFullYear() - 1
  await api(page.request, ledgerApi.addExpense, {
    body: {
      date: `${lastYear}-12-01`,
      accountId: accounts.find((a) => a.key === 'rent')?.id ?? '',
      grossFils: 40_000,
      paidFrom: 'bank',
      branchId: null,
    },
  })
  await page.goto('/money/accounts')
  await page.getByRole('tab', { name: 'Close the books' }).click()
  // Closing any range asks what that month used and was not billed for, as the month end does.
  const closeRange = page.getByRole('button', { name: 'Close', exact: true })
  await expect(closeRange).toBeDisabled()
  await page.getByRole('button', { name: 'No, nothing' }).click()
  await expect(closeRange).toBeEnabled()
  await page.getByRole('button', { name: 'Close the year' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Close the year' }).click()
  await expect(page.getByRole('button', { name: 'Open it again' })).toBeVisible()
  await page.locator('summary').click()
  await expect(page.getByRole('cell', { name: /6100/ }).last()).toBeVisible()
  await expectGoodPage(page)
  await page.getByRole('tab', { name: 'Trial balance' }).click()
  await expect(page.getByRole('cell', { name: /3100/ })).toBeVisible()
  // On paper the statement says whose it is and for which days.
  await page.emulateMedia({ media: 'print' })
  await expect(page.locator('[data-paper-head]')).toContainText('Period')
  await expect(page.locator('[data-paper-head]')).toBeVisible()
  await page.emulateMedia({ media: 'screen' })

  // A cost found after the closing leaves the closed figure as it was and is listed under it.
  const bank = accounts.find((a) => a.key === 'bank')?.id ?? ''
  const rent = accounts.find((a) => a.key === 'rent')?.id ?? ''
  await api(page.request, ledgerApi.postJournal, {
    body: {
      date: `${lastYear}-12-15`,
      branchId: null,
      note: 'Rent found late',
      intoClosedYear: true,
      lines: [
        { accountId: rent, debitFils: 5_000, creditFils: 0 },
        { accountId: bank, debitFils: 0, creditFils: 5_000 },
      ],
    },
  })
  await page.getByRole('tab', { name: 'Close the books' }).click()
  await page.reload()
  await page.getByRole('tab', { name: 'Close the books' }).click()
  await expect(page.getByText('Changed after closing')).toBeVisible()
  await expect(page.getByText(/Rent found late/)).toBeVisible()
  await expect(page.getByText(/Today the books have/)).toBeVisible()
  await page.getByRole('tab', { name: 'Export' }).click()
  await expect(page.getByText(/No closing entry is sent/)).toBeVisible()
})

test('reversing a journal entry asks first, and is dated as the entry unless changed', async ({ page }) => {
  await ready(page)
  await page.goto('/money/accounts')
  await page.getByRole('tab', { name: 'Journal' }).click()
  const { items } = await api(page.request, ledgerApi.journal)
  await page.getByRole('row', { name: /Sale / }).first().click()
  const dialog = page.getByRole('dialog').first()
  await dialog.getByRole('button', { name: 'Reverse this entry' }).click()
  const ask = page.getByRole('dialog').filter({ has: page.getByLabel('Date of the reversal') })
  await expect(ask.getByLabel('Date of the reversal')).not.toHaveValue('')
  // Nothing is posted until it is answered.
  expect((await api(page.request, ledgerApi.journal)).items).toHaveLength(items.length)
  await ask.getByRole('button', { name: 'Reverse this entry' }).click()
  await expect
    .poll(async () => (await api(page.request, ledgerApi.journal)).items.length)
    .toBe(items.length + 1)
})

test('a permit to renew is priced on the cash flow page and taken out of its week', async ({ page }) => {
  const who = await signUp(page)
  const inDays = (n: number) => localDate(new Date(Date.now() + n * 86_400_000))
  const { id } = await api(page.request, complianceApi.addItem, {
    body: { title: 'Signboard permit' },
    branchId: who.branchId,
  })
  await api(page.request, complianceApi.addRecord, {
    params: { id },
    body: { issuedOn: inDays(-355), expiresOn: inDays(10) },
    branchId: who.branchId,
  })
  await page.goto('/money/cash-flow')
  const row = page.getByTestId('renewal').filter({ hasText: 'Signboard permit' })
  await row.getByLabel(/^Cost of Signboard permit/).fill('1200')
  await row.getByRole('button', { name: 'Save cost' }).click()
  await expect(row.getByRole('button', { name: 'Save cost' })).toBeDisabled()
  await expect(page.getByRole('row', { name: /1,200\.00 -1,200\.00/ })).toBeVisible()
  await expectGoodPage(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await expectGoodPage(page)
  await useArabic(page)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'التجديدات خلال 13 أسبوعاً' })).toBeVisible()
  await expectGoodPage(page)
})
