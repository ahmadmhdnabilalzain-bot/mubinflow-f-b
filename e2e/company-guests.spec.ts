import { identityApi, ledgerApi, orderingApi, paymentsApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

const WORDS = {
  en: {
    open: 'Creek Offices',
    name: 'Name',
    limit: 'Limit for a month (empty: none)',
    add: 'Add person',
    account: 'House account',
    who: 'Who of Creek Offices is signing?',
    take: /Creek Offices/,
    report: 'Month report',
    signed: /Signed in/,
  },
  ar: {
    open: 'Creek Offices',
    name: 'الاسم',
    limit: 'الحد الشهري (فارغ: بلا حد)',
    add: 'إضافة شخص',
    account: 'حساب آجل',
    who: 'من يوقّع عن Creek Offices؟',
    take: /Creek Offices/,
    report: 'تقرير الشهر',
    signed: /الموقَّع في/,
  },
}

for (const lang of ['en', 'ar'] as const) {
  test(`a company's person signs at the till within their limit, and the month is reported (${lang})`, async ({
    page,
  }) => {
    const w = WORDS[lang]
    const company = await signUp(page)
    await api(page.request, identityApi.updateCompany, {
      body: { name: 'Palm', legalName: 'Palm LLC', trn: '100000000000003', language: 'en' },
    })
    const venue = await stockVenue(company)
    const accountId = crypto.randomUUID()
    await api(page.request, ledgerApi.saveHouseAccount, {
      params: { id: accountId },
      body: { name: 'Creek Offices', limitFils: null },
    })
    if (lang === 'ar') await useArabic(page)

    await page.goto('/money/customer-accounts')
    await page.getByText('Creek Offices').first().click()
    const panel = page.getByRole('dialog')
    await panel.getByLabel(w.name, { exact: true }).fill('Sara')
    await panel.getByLabel(w.limit).fill('500')
    await panel.getByRole('button', { name: w.add }).click()
    await expect(panel.getByText('Sara')).toBeVisible()
    await expectGoodPage(page)

    await api(page.request, paymentsApi.openShift, {
      body: { drawer: 'Till 1', floatFils: 10_000 },
      branchId: company.branchId,
    })
    const order = await api(page.request, orderingApi.openOrder, {
      body: { channel: 'counter' },
      branchId: company.branchId,
    })
    const full = await api(page.request, orderingApi.addLines, {
      params: { id: order.id },
      body: { lines: [{ menuItemId: venue.menu.items.latte, qty: 1_000 }], send: true },
      branchId: company.branchId,
    })
    await page.goto(`/pos/pay/${full.checks[0]?.id}`)
    await page.getByRole('button', { name: w.account, exact: true }).click()
    const dialog = page.getByRole('dialog')
    const take = dialog.getByRole('button', { name: w.take })
    await expect(take).toBeDisabled()
    await dialog.getByLabel(w.who).selectOption({ index: 1 })
    await take.click()
    await expect(dialog).toHaveCount(0)

    await page.goto('/money/customer-accounts')
    await page.getByText('Creek Offices').first().click()
    await page.getByRole('link', { name: w.report }).click()
    await expect(page.getByRole('heading', { name: w.signed })).toBeVisible()
    await expect(page.getByRole('cell', { name: 'Sara' }).first()).toBeVisible()
    await expectGoodPage(page)
  })
}
