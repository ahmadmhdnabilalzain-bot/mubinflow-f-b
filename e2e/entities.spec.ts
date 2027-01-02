import { identityApi, taxApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { seedSales } from './support/seed.ts'

const TRN_A = '100000000000003'
const TRN_B = '100000000000013'

const register = (page: Parameters<typeof signUp>[0]) =>
  api(page.request, identityApi.updateCompany, {
    body: { name: 'Palm Kitchen', legalName: 'Palm Kitchen LLC', trn: TRN_A, language: 'en' },
  })

test('an owner adds a second company, puts a branch under it and sees its own VAT return', async ({
  page,
}) => {
  await signUp(page)
  await register(page)
  await api(page.request, identityApi.createBranch, {
    body: { name: 'Majaz', emirate: 'SHJ', venueTypes: ['restaurant'] },
  })

  // Quiet until there is a second company.
  await page.goto('/settings/company')
  await expect(page.getByRole('heading', { name: 'Your companies' })).toHaveCount(0)
  await page.getByRole('button', { name: 'I have another company with its own tax number' }).click()
  const form = page.getByRole('dialog')
  await form.getByLabel('Legal name', { exact: true }).fill('Palm Sharjah LLC')
  await form.getByLabel('Tax registration number (TRN)').fill(TRN_B)
  await form.getByLabel('Emirate').selectOption('SHJ')
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('heading', { name: 'Your companies' })).toBeVisible()
  await expect(page.getByRole('row', { name: /Palm Sharjah LLC/ })).toContainText(TRN_B)

  await page.getByRole('row', { name: /Majaz/ }).last().getByRole('button').first().click()
  const panel = page.getByRole('dialog')
  await panel.getByLabel('Company', { exact: true }).selectOption({ label: 'Palm Sharjah LLC' })
  await panel.getByRole('button', { name: 'Move the branch' }).click()
  await expect(page.getByText('Saved').first()).toBeVisible()
  await panel.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByRole('row', { name: /Palm Sharjah LLC/ })).toContainText('Majaz')

  await page.goto('/money/vat')
  await expect(page.getByText(`This return is for Palm Kitchen LLC, tax number ${TRN_A}.`)).toBeVisible()
  await page.getByLabel('Company', { exact: true }).selectOption({ label: 'Palm Sharjah LLC' })
  await expect(page.getByText(`This return is for Palm Sharjah LLC, tax number ${TRN_B}.`)).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Tax group' })).toBeVisible()
  await page.getByRole('button', { name: 'No tax group' }).click()
  await expect(page.getByText('Each company files its own return.')).toBeVisible()
})

for (const lang of ['en', 'ar'] as const) {
  test(`screens with two companies are accessible and fit a phone (${lang})`, async ({ page }) => {
    test.setTimeout(90_000)
    if (lang === 'ar') await useArabic(page)
    const who = await signUp(page)
    await register(page)
    await api(page.request, identityApi.saveLegalEntity, {
      params: { id: crypto.randomUUID() },
      body: { name: 'Palm Sharjah LLC', trn: TRN_B, emirate: 'SHJ' },
    })
    seedSales(who)
    await expect
      .poll(
        async () => (await api(page.request, taxApi.listInvoices, { branchId: who.branchId })).items.length,
      )
      .toBeGreaterThan(0)
    for (const size of [
      { width: 1366, height: 768 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(size)
      for (const path of ['/settings/company', '/money/vat', '/money/accounts', '/reports']) {
        await page.goto(path)
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
        await expect(page.getByText(lang === 'en' ? 'Loading' : 'جارٍ التحميل')).toHaveCount(0)
        await expectGoodPage(page)
      }
    }
  })
}
