import { containersApi, paymentsApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'

test('a pot goes out with a deposit and comes home with the money given back', async ({ page }) => {
  const { branchId } = await signUp(page)
  await api(page.request, paymentsApi.openShift, { branchId, body: { drawer: 'Till 1', floatFils: 10_000 } })
  await page.goto('/containers')
  await page.getByRole('button', { name: 'Add a kind' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name', { exact: true }).fill('Harees pot')
  await dialog.getByLabel('Name in Arabic').fill('قدر هريس')
  await dialog.getByLabel('How many we have').fill('3')
  await dialog.getByLabel('Deposit for each').fill('100')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await page.getByRole('button', { name: 'Lend out' }).click()
  await dialog.getByLabel('Who takes it').fill('Umm Ali')
  await dialog.getByLabel('Mobile').fill('0501234567')
  await dialog.getByRole('button', { name: 'Give it out' }).click()
  const loan = page.getByRole('listitem', { name: 'Umm Ali' })
  await expect(loan.getByText(/Holding AED\s100\.00/)).toBeVisible()
  await expect(page.getByText('2 of 3 here')).toBeVisible()
  await expectGoodPage(page)
  await loan.getByRole('button', { name: 'Came back' }).click()
  await expect(dialog.getByLabel(/Give back the AED\s100\.00 deposit/)).toBeChecked()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Everything is home.')).toBeVisible()
  expect(await api(page.request, containersApi.board, { branchId })).toMatchObject({ loans: [] })
})

test('trays and pots read in Arabic on a phone', async ({ page }) => {
  const { branchId } = await signUp(page)
  const id = crypto.randomUUID()
  await api(page.request, containersApi.save, {
    branchId,
    params: { id },
    body: { name: 'Harees pot', nameAr: 'قدر هريس', depositFils: 10_000, owned: 3 },
  })
  await api(page.request, containersApi.lend, {
    branchId,
    params: { id: crypto.randomUUID() },
    body: { containerId: id, qty: 1, holderName: 'أم علي', dueOn: '2020-01-01' },
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await useArabic(page)
  await page.goto('/containers')
  await expect(page.getByRole('listitem', { name: 'أم علي' }).getByText('متأخر')).toBeVisible()
  await expectGoodPage(page)
})
