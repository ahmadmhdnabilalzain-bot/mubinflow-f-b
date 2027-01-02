import { complianceApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'

const day = (back: number) => new Date(Date.now() - back * 86_400_000).toISOString().slice(0, 10)

test('two repairs on an old machine say replace it, with what they cost', async ({ page }) => {
  await signUp(page)
  await page.goto('/compliance/safety')
  await page.getByRole('tab', { name: 'Equipment' }).click()
  await page.getByRole('button', { name: 'Add equipment' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Type').selectOption('other')
  await dialog.getByLabel('Name').fill('Coffee machine')
  await dialog.getByLabel('Bought on').fill('2018-01-01')
  await dialog.getByLabel('Price of a new one').fill('20000')
  await dialog.getByLabel('Expected life in years').fill('7')
  await dialog.getByRole('button', { name: 'Save equipment' }).click()
  await page.getByRole('cell', { name: 'Coffee machine' }).click()
  for (const cost of ['1500', '2000']) {
    await dialog.getByLabel('What was done').selectOption('repair')
    await dialog.getByLabel('What it cost').fill(cost)
    await dialog.getByLabel('Days out of use').fill('4')
    await dialog.getByRole('button', { name: 'Save entry' }).click()
    await expect(dialog.getByLabel('What it cost')).toHaveValue('')
  }
  const advice = dialog.getByRole('region', { name: 'Repair or replace' })
  await expect(advice.getByText('Replace', { exact: true })).toBeVisible()
  await expect(advice.getByText(/2 repairs, AED\s3,500\.00 spent, 8 days/)).toBeVisible()
  await expectGoodPage(page)
})

test('repair or replace reads in Arabic on a phone', async ({ page }) => {
  const { branchId } = await signUp(page)
  const id = crypto.randomUUID()
  await api(page.request, complianceApi.saveEquipment, {
    branchId,
    params: { id },
    body: {
      kind: 'other',
      name: 'ماكينة القهوة',
      boughtOn: '2018-01-01',
      newPriceFils: 2_000_000,
      lifeYears: 7,
    },
  })
  await api(page.request, complianceApi.addEquipmentEvent, {
    branchId,
    params: { id },
    body: { kind: 'repair', onDate: day(3), costFils: 1_100_000, daysOut: 9 },
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await useArabic(page)
  await page.goto('/compliance/safety')
  await page.getByRole('tab', { name: 'المعدات' }).click()
  await expect(page.getByText('استبدله').first()).toBeVisible()
  await expectGoodPage(page)
})
