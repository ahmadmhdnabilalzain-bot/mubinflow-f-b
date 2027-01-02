import { expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'

const today = () => new Date(Date.now() + 4 * 3_600_000).toISOString().slice(0, 10)

test('used oil is logged, and food out of temperature is timed on the kitchen screen', async ({ page }) => {
  await signUp(page)
  await page.goto('/compliance/safety')
  await page.getByRole('tab', { name: 'Used cooking oil' }).click()
  await page.getByLabel('Collected on').fill(today())
  await page.getByLabel('Litres').fill('45')
  await page.getByLabel('Manifest number').fill('M-77')
  await page.getByLabel('Collector').fill('Green Oil LLC')
  await page.getByRole('button', { name: 'Save collection' }).click()
  await expect(page.getByRole('row', { name: /45 L.*M-77.*Green Oil/ })).toBeVisible()
  await expectGoodPage(page)

  await page.goto('/safety')
  await page.getByRole('button', { name: 'Food out of temperature' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Which food?').fill('Rice')
  await dialog.getByRole('button', { name: 'Hot', exact: true }).click()
  await dialog.getByRole('button', { name: 'Save check' }).click()
  await expect(page.getByRole('button', { name: /Rice.*Serve or throw away by/ })).toBeVisible()
  await expectGoodPage(page)
})

test('the pork sign prints in both languages, and the alcohol report reads in Arabic', async ({ page }) => {
  await signUp(page, { emirate: 'AUH', alcoholLicensed: true })
  await page.goto('/print/sign/pork')
  await expect(page.getByText('Pork products only')).toBeVisible()
  await expect(page.getByText('لمنتجات لحم الخنزير فقط')).toBeVisible()

  await useArabic(page)
  await page.goto('/compliance/alcohol')
  await expect(page.getByRole('heading', { name: 'تقرير مبيعات الكحول' })).toBeVisible()
  await expect(page.getByText('لا مبيعات كحول في هذه الفترة')).toBeVisible()
  await expectGoodPage(page)
})
