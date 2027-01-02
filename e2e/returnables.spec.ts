import { purchasingApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'

const brewer = { name: 'Gulf Brewers', trn: '100000000000003', termsDays: 30 }

async function supplierWithBill(page: Parameters<typeof signUp>[0], branchId: string) {
  const supplierId = crypto.randomUUID()
  await api(page.request, purchasingApi.saveSupplier, { branchId, params: { id: supplierId }, body: brewer })
  await api(page.request, purchasingApi.postBill, {
    branchId,
    body: {
      supplierId,
      number: 'GB-7',
      date: new Date(Date.now() - 24 * 3_600_000).toISOString().slice(0, 10),
      lines: [{ account: 'returnables', description: 'Keg deposit', netFils: 60_000, vatFils: 0 }],
    },
  })
  return supplierId
}

test('kegs come with a bill, go back, and the deposit comes off the bill', async ({ page }) => {
  test.setTimeout(60_000)
  const { branchId } = await signUp(page)
  await supplierWithBill(page, branchId)
  const dialog = page.getByRole('dialog')

  await page.goto('/purchasing/returnables')
  await expect(page.getByText('No returnable containers yet')).toBeVisible()
  await page.getByRole('button', { name: 'Add a container' }).click()
  await dialog.getByLabel('Supplier').selectOption({ label: 'Gulf Brewers' })
  await dialog.getByLabel('Container', { exact: true }).fill('Keg 30 l')
  await dialog.getByLabel('Deposit for one').fill('150')
  await dialog.getByRole('button', { name: 'Save' }).click()

  await expect(page.getByText(/Bill GB-7: AED\s600\.00/)).toBeVisible()
  const row = page.getByRole('row', { name: /Keg 30 l/ })
  await row.getByRole('button', { name: 'Received' }).click()
  await dialog.getByLabel('How many').fill('4')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(row).toContainText(/AED\s600\.00/)

  await row.getByRole('button', { name: 'Give back' }).click()
  await dialog.getByLabel('How many').fill('3')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(row).toContainText(/AED\s150\.00/)
  await expectGoodPage(page)

  await page.getByRole('button', { name: 'Deposit paid back' }).click()
  await expect(dialog.getByLabel('How')).toHaveValue('bill')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Suppliers owe back')).toHaveCount(0)
  await page.goto('/purchasing/bills')
  await expect(page.getByRole('row', { name: /GB-7/ })).toContainText('Partly paid')
})

for (const lang of ['en', 'ar'] as const) {
  test(`the containers page is accessible and fits a phone (${lang})`, async ({ page }) => {
    if (lang === 'ar') await useArabic(page)
    const { branchId } = await signUp(page)
    const supplierId = await supplierWithBill(page, branchId)
    const returnableId = crypto.randomUUID()
    await api(page.request, purchasingApi.saveReturnable, {
      branchId,
      params: { id: returnableId },
      body: { supplierId, name: 'Keg 30 l', nameAr: 'برميل 30 لتر', kind: 'keg', depositFils: 15_000 },
    })
    await api(page.request, purchasingApi.receiveReturnables, {
      branchId,
      body: { moveId: crypto.randomUUID(), returnableId, qty: 2 },
    })
    for (const size of [
      { width: 1366, height: 768 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(size)
      await page.goto('/purchasing/returnables')
      await expect(page.getByRole('cell').first()).toBeVisible()
      await expectGoodPage(page)
    }
  })
}
