import { orderingApi, setupApi, taxApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { seedSales } from './support/seed.ts'

test('a new café answers the guide, takes the sample menu and goes live', async ({ page }) => {
  await signUp(page, { venueTypes: ['cafe'] })
  await page.goto('/')
  await page.getByRole('link', { name: 'Open the guide' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Before the first sale' })).toContainText(
    'VAT and charges, Menu',
  )

  // The first step still to do is open: the business.
  await page.getByLabel('Trade licence number').fill('CN-1234567')
  await page.getByLabel('Address').fill('Marina Walk, Dubai')
  await page.getByRole('button', { name: 'Save' }).click()
  // Opening hours, with the usual times already filled in.
  await expect(page.getByLabel('Open from')).toHaveValue('12:00')
  await page.getByRole('button', { name: 'Save' }).click()
  await page.getByRole('button', { name: 'These are right' }).click()
  await page.getByRole('button', { name: 'Make the tables' }).click()
  await page.getByRole('button', { name: 'One screen for everything' }).click()

  await page.getByRole('button', { name: 'Take the sample menu' }).click()
  await expect(page.getByText(/The sample menu is saved as a draft/)).toBeVisible()
  // Said at the top, with the button there: under seventeen dishes nobody sees that nothing can be sold yet.
  await expect(page.getByText('It is not published yet', { exact: false })).toBeVisible()
  const dishes = await page.getByRole('table').boundingBox()
  const publish = await page.getByRole('button', { name: 'The warnings are right, publish' }).boundingBox()
  expect(publish?.y).toBeLessThan(dishes?.y ?? 0)
  await page.getByRole('button', { name: 'The warnings are right, publish' }).click()
  await expect(page.getByRole('link', { name: 'Coffee and cups' })).toBeVisible()
  await page.getByRole('button', { name: 'I have looked' }).click()

  await page.getByLabel('Name', { exact: true }).fill('Sara')
  await page.getByLabel('PIN', { exact: true }).fill('2468')
  await page.getByRole('button', { name: 'Add person' }).click()
  await expect(page.getByText('Sara was added.', { exact: true })).toBeVisible()
  await expect(page.getByText('Everything needed for the first sale is in place.')).toBeVisible()

  await page.getByLabel('A test bill printed correctly').check()
  await page.getByRole('button', { name: 'Go live' }).click()
  await expect(page.getByText(/has been selling with the system since/)).toBeVisible()
  await expect(page.getByLabel('A test bill printed correctly')).toBeChecked()
  await expectGoodPage(page)
})

test('a file is checked, brought in and undone as a whole', async ({ page }) => {
  const { branchId } = await signUp(page)
  await page.goto('/setup/imports')
  await page.getByLabel('What', { exact: true }).selectOption('ingredients')
  await page.getByLabel('Excel or CSV file').setInputFiles({
    name: 'stock.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('Item name,Unit,Qty,Cost\nFlour,kg,10,4\nOil,barrel,1,20\n'),
  })
  // The headings of another system are matched for the person.
  await expect(page.getByLabel('Name *')).toHaveValue('0')
  await page.getByRole('button', { name: 'Check the file' }).click()
  await expect(page.getByRole('row', { name: /Oil/ })).toContainText('is not a value we know')
  await page.getByRole('button', { name: 'Import these rows: 1' }).click()
  await expect(page.getByText('Rows imported: 1.')).toBeVisible()
  await expectGoodPage(page)

  await page.getByRole('button', { name: 'Undo' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByText('The import was undone.', { exact: true })).toBeVisible()
  const [run] = await api(page.request, setupApi.listImports, { branchId })
  expect(run?.undoneAt).not.toBeNull()
})

test('in practise mode a sale is taken and no invoice exists', async ({ page }) => {
  const { branchId } = await signUp(page, { venueTypes: ['cafe'] })
  await api(page.request, setupApi.takeSample, { branchId })
  await api(page.request, setupApi.publishSample, { branchId })

  await page.goto('/pos/practice')
  await page.getByRole('button', { name: 'Start practising' }).click()
  await expect(page.getByText('Practice mode: nothing here is sold')).toBeVisible()
  await page.goto('/pos/counter')
  await page.getByRole('button', { name: /^Flat white/ }).click()
  await page.getByRole('button', { name: 'Take payment' }).click()
  await page.getByRole('button', { name: 'Exact' }).click()
  await expect(page.getByText('Practice only: no money was taken and no invoice was made.')).toBeVisible()
  await expectGoodPage(page)

  const invoices = await api(page.request, taxApi.listInvoices, { query: {}, branchId })
  expect(invoices.items).toEqual([])
  const history = await api(page.request, orderingApi.history, { query: {}, branchId })
  expect(history.items).toEqual([])

  await page.getByRole('link', { name: 'End' }).click()
  await page.getByRole('button', { name: 'End practising' }).click()
  await expect(page.getByRole('button', { name: 'Start practising' })).toBeVisible()
  await expect(page.getByText('Practice mode: nothing here is sold')).toHaveCount(0)
})

test('the setup pages read in Arabic and on a phone', async ({ page }) => {
  const { branchId } = await signUp(page, { venueTypes: ['restaurant'] })
  await api(page.request, setupApi.takeSample, { branchId })
  await useArabic(page)
  for (const size of [
    { width: 1366, height: 768 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(size)
    await page.goto('/setup')
    await expect(page.getByRole('heading', { name: 'التجهيز للافتتاح' })).toBeVisible()
    await page.locator('#step-menu').click()
    await expect(page.getByText(/حُفظت القائمة التجريبية/)).toBeVisible()
    await expectGoodPage(page)
    await page.goto('/setup/imports')
    await expect(page.getByRole('heading', { name: 'استيراد البيانات' })).toBeVisible()
    await expectGoodPage(page)
    await page.goto('/setup/old-till')
    await expect(page.getByRole('row')).toHaveCount(15)
    await expectGoodPage(page)
    await page.goto('/pos/practice')
    await expect(page.getByRole('button', { name: 'بدء التدريب' })).toBeVisible()
    await expectGoodPage(page)
  }
})

test('the equipment page says what this venue needs, in both languages', async ({ page }) => {
  await signUp(page, { venueTypes: ['bakery'] })
  await page.goto('/setup')
  await page.locator('#step-tills').click()
  await page.getByRole('link', { name: 'What to buy, and power and internet failures' }).click()
  await expect(page.getByText('No device has been tried with MubinFlow yet.', { exact: false })).toBeVisible()
  await expect(page.getByRole('term').filter({ hasText: 'Scale' })).toContainText('needed')
  await page.getByLabel('Show the list for').selectOption('restaurant')
  await expect(page.getByRole('term').filter({ hasText: 'Scale' })).toHaveCount(0)
  await expectGoodPage(page)

  await useArabic(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.reload()
  await expect(page.getByRole('heading', { name: 'المعدات والكهرباء والإنترنت' })).toBeVisible()
  await expectGoodPage(page)
})

test('a bar without the licence ticked is told why its sample has no drinks with alcohol', async ({
  page,
}) => {
  await signUp(page, { venueTypes: ['bar'] })
  await page.goto('/setup')
  await page.locator('#step-menu').click()
  await expect(page.getByText('not marked as licensed for alcohol', { exact: false })).toBeVisible()
  await expectGoodPage(page)
})

test('a first cash sale: the shift is opened from the bill and comes back to it', async ({ page }) => {
  const { branchId } = await signUp(page, { venueTypes: ['cafe'] })
  await api(page.request, setupApi.takeSample, { branchId })
  await api(page.request, setupApi.publishSample, { branchId })
  await page.goto('/pos/counter')
  await page.getByRole('button', { name: /^Espresso/ }).click()
  await page.getByRole('button', { name: 'Take payment' }).click()
  // A café has no rooms to charge.
  await expect(page.getByRole('button', { name: 'Bank transfer' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Charge to room' })).toHaveCount(0)
  await page.getByRole('link', { name: 'Open shift' }).click()
  await page.getByRole('button', { name: 'Open shift' }).click()
  await expect(page).toHaveURL(/\/pos\/pay\//)
  await page.getByRole('button', { name: 'Exact amount' }).click()
  await expect(page.getByRole('link', { name: 'Back to the till' })).toBeVisible()
})

test('the old till’s own report is brought in and every difference is shown', async ({ page }) => {
  seedSales(await signUp(page))
  await page.goto('/setup/old-till')
  await page
    .getByRole('button', { name: /Old till total for/ })
    .first()
    .click()
  await page.getByRole('link', { name: 'Show every difference' }).click()
  await page.getByLabel('Report of items sold').setInputFiles({
    name: 'items.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('Item name,Items sold,Gross sales\nMixed grill,2,240.00\nAdas soup,2,50.00\n'),
  })
  await expect(page.getByText('2 lines read')).toBeVisible()
  await page.getByRole('button', { name: 'Save and compare' }).click()
  await expect(page.getByText('3 of 4 dishes differ.')).toBeVisible()
  await page.getByLabel('“Adas soup” is which dish here?').selectOption('Lentil soup')
  await expect(page.getByText('“Adas soup” is which dish here?')).toHaveCount(0)
  await expect(page.getByText('1 of 3 dishes differ.')).toBeVisible()
  await expect(page.getByLabel('Total of the day')).toHaveValue('290.00')
  await expectGoodPage(page)

  await page.setViewportSize({ width: 390, height: 844 })
  await useArabic(page)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'صنفاً صنفاً' })).toBeVisible()
  await expectGoodPage(page)
})
