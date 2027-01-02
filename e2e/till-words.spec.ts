import { identityApi, paymentsApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

test('a cashier types an order in words, sees what was understood and adds it', async ({ page }) => {
  const company = await signUp(page)
  await stockVenue(company)
  await api(page.request, identityApi.updateCompany, {
    body: { name: 'Palm Kitchen', legalName: 'Palm Kitchen LLC', trn: '100000000000003', language: 'en' },
  })
  await api(page.request, paymentsApi.openShift, {
    body: { drawer: 'Till 1', floatFils: 10_000 },
    branchId: company.branchId,
  })
  await page.goto('/pos/counter')
  await page.getByRole('button', { name: 'Type or say the order' }).click()
  await page.getByLabel('Order', { exact: true }).fill('two margherita and a pizza, she is allergic to nuts')
  const understood = page.getByTestId('understood')
  await expect(understood).toContainText('2 × Margherita')
  await expect(page.getByRole('alert')).toContainText('allergy')
  await expect(page.getByText(/Not understood/).first()).toBeVisible()
  await expectGoodPage(page)
  await page.getByRole('button', { name: 'Add to the sale' }).click()
  // A dish that needs a size asks for it, as a tap would.
  const sheet = page.getByRole('dialog', { name: /Margherita/ })
  if (await sheet.isVisible()) await sheet.getByRole('button', { name: /Add/ }).last().click()
  await expect(page.getByRole('region', { name: 'This sale' })).toContainText('Margherita')

  await useArabic(page)
  await page.reload()
  await page.getByRole('button', { name: 'اكتب الطلب أو قُله' }).click()
  await page.getByLabel('الطلب', { exact: true }).fill('شيء غير موجود')
  await expect(page.getByText('لم يُتعرَّف على أي طبق من القائمة.')).toBeVisible()
  await expectGoodPage(page)
})
