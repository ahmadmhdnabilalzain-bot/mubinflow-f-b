import { setupApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'

const FILE =
  'name,nameAr,section,price,allergens,calories\nLabneh,لبنة,From the file,20,milk,300\nFatteh,فتة,From the file,22,gluten,400\n'

test('a file brought into a selling menu waits for its check, then goes on in one press', async ({
  page,
}) => {
  const { branchId } = await signUp(page)
  await api(page.request, setupApi.takeSample, { branchId })
  await api(page.request, setupApi.publishSample, { branchId })
  await page.goto('/menu/items/import')
  await page.getByLabel('Excel or CSV file, headings in the first row').setInputFiles({
    name: 'menu.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(FILE),
  })
  await page.getByLabel('Put new items on this menu').selectOption({ label: 'Sample menu' })
  await page.getByRole('button', { name: 'Check the rows' }).click()
  await expect(page.getByText('Waits for your check').first()).toBeVisible()
  await page.getByRole('button', { name: 'Import 2 rows' }).click()
  await expect(page.getByRole('heading', { name: '2 dishes wait for your check' })).toBeVisible()
  await expectGoodPage(page)
  await page.getByRole('checkbox', { name: /I have checked the allergens/ }).click()
  await page.getByRole('button', { name: 'Confirm 2 dishes and put them on the menu' }).click()
  await expect(page.getByRole('heading', { name: /wait for your check/ })).toHaveCount(0)

  await useArabic(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/menu/items')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expectGoodPage(page)
})
