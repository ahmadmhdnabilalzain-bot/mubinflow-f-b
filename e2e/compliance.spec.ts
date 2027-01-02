import { aiApi, complianceApi, purchasingApi, stockApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'

const day = (offset = 0) => new Date(Date.now() + (4 + offset * 24) * 3_600_000).toISOString().slice(0, 10)

test('an owner gets the list of permits and records a licence', async ({ page }) => {
  await signUp(page)
  await page.goto('/compliance/licences')
  await expect(page.getByText('This branch is not ready for an inspection today.')).toBeVisible()
  await page.getByLabel('We have seating outdoors').check()
  await page.getByRole('button', { name: 'Make my list' }).click()
  await expect(page.getByRole('row', { name: /outdoor/i })).toBeVisible()

  await page.getByRole('button', { name: /Trade licence/ }).click()
  const panel = page.getByRole('dialog')
  await expect(panel.getByText('Documents to bring')).toBeVisible()
  await panel.getByRole('button', { name: 'Save certificate' }).click()
  await expect(panel.getByText('Enter the expiry date on the certificate.')).toBeVisible()
  await panel.getByLabel('Number').fill('TL-100')
  await panel.getByLabel('Expires').fill(day(200))
  await panel.getByRole('button', { name: 'Save certificate' }).click()
  await expect(panel.getByText('Valid', { exact: true })).toBeVisible()
  await panel.getByRole('button', { name: 'Close' }).click()
  await expect(page.getByRole('row', { name: /Trade licence.*Valid/ })).toBeVisible()
})

test('a warm fridge asks what was done before it is saved', async ({ page }) => {
  const { branchId } = await signUp(page)
  await api(page.request, complianceApi.saveEquipment, {
    branchId,
    params: { id: crypto.randomUUID() },
    body: { kind: 'fridge', name: 'Walk-in' },
  })
  await page.goto('/safety')
  await page.getByRole('button', { name: 'Fridge temperature' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Walk-in' }).click()
  await dialog.getByRole('button', { name: '9', exact: true }).click()
  await dialog.getByRole('button', { name: 'Save check' }).click()
  await expect(dialog.getByText('Outside the limit')).toBeVisible()
  await dialog.getByLabel('Or describe it').fill('Moved the food to the other fridge')
  await dialog.getByRole('button', { name: 'Save with this action' }).click()
  await expect(page.getByRole('button', { name: /Check again: Walk-in/ })).toBeVisible()

  await page.goto('/compliance/safety')
  await expect(page.getByRole('row', { name: /Walk-in.*9 °C.*Problem/ })).toBeVisible()
  await page.getByRole('tab', { name: 'Equipment' }).click()
  await page.getByRole('button', { name: 'Walk-in' }).click()
  await expect(page.getByRole('img', { name: /Temperatures of Walk-in/ })).toBeVisible()
})

test('an opening checklist is signed with a finger and kept with its signature', async ({ page }) => {
  await signUp(page)
  await page.goto('/safety')
  await page
    .getByRole('button', { name: /^Cleaning/ })
    .last()
    .click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('What was cleaned or checked?').fill('Opening checklist')
  await dialog.getByRole('button', { name: 'Yes, all good' }).click()
  const pad = dialog.getByRole('img', { name: 'Sign here' })
  await pad.scrollIntoViewIfNeeded()
  const box = await pad.boundingBox()
  if (!box) throw new Error('no signature pad')
  await page.mouse.move(box.x + 30, box.y + 30)
  await page.mouse.down()
  await page.mouse.move(box.x + 120, box.y + 60, { steps: 5 })
  await page.mouse.up()
  await dialog.getByRole('button', { name: 'Save check' }).click()
  await expect(dialog).toHaveCount(0)
  await page.goto('/compliance/safety')
  await page.getByRole('button', { name: /Opening checklist/ }).click()
  await expect(page.getByRole('dialog').getByRole('link', { name: 'File 1' })).toBeVisible()
})

test('an inspection visit is recorded, shown in inspection mode and followed until fixed', async ({
  page,
}) => {
  await signUp(page)
  await page.goto('/compliance/inspection')
  await page.getByRole('button', { name: 'Record inspection visit' }).click()
  const panel = page.getByRole('dialog')
  await panel.getByLabel('Authority').fill('Dubai Municipality')
  await panel.getByLabel('Result').selectOption('conditions')
  await panel.getByRole('button', { name: 'Add violation' }).click()
  await panel.getByLabel('What the inspector found').fill('Grease trap is full')
  await panel.getByRole('button', { name: 'Save visit' }).click()
  await expect(page.getByText('Grease trap is full')).toBeVisible()

  await page.getByRole('button', { name: 'Start inspection mode' }).click()
  const mode = page.getByTestId('inspection-mode')
  await expect(mode.getByRole('heading', { name: 'Licences and permits' })).toBeVisible()
  await expect(mode.getByRole('cell', { name: 'Dubai Municipality' })).toBeVisible()
  await expect(mode.getByRole('button', { name: /fixed/i })).toHaveCount(0)
  await mode.getByRole('button', { name: 'Leave inspection mode' }).click()

  await page.getByRole('button', { name: 'Mark as fixed' }).click()
  await page.getByRole('dialog').getByLabel('What was done').fill('Emptied by the contractor')
  await page.getByRole('button', { name: 'Save as fixed' }).click()
  await expect(page.getByText('Fixed', { exact: true })).toBeVisible()
})

test('an inspection report is read from a photo, shown in the page, found again and given to a person', async ({
  page,
}) => {
  const { branchId } = await signUp(page)
  await api(page.request, aiApi.save, {
    body: { provider: 'anthropic', keySource: 'seller', models: {}, monthlyLimitFils: 5_000 },
    branchId,
  })
  await page.goto('/compliance/inspection')
  await page.getByRole('button', { name: 'Record inspection visit' }).click()
  const panel = page.getByRole('dialog')
  await panel.getByLabel('Add the inspection report').setInputFiles('e2e/support/practice-picture.jpg')
  await panel.getByRole('button', { name: 'Read the paper' }).click()
  // The practice model's answer lands in the form for the person to check.
  await expect(panel.getByLabel('Authority')).toHaveValue('Dubai Municipality', { timeout: 20_000 })
  await expect(panel.getByLabel('What the inspector found')).toHaveValue('Door seal of the cold room is torn')
  await expectGoodPage(page)
  await panel.getByRole('button', { name: 'Save visit' }).click()
  await expect(page.getByRole('region', { name: 'Grades over time' })).toContainText('Grade B')

  await page.getByRole('button', { name: 'Show the paper' }).click()
  await expect(page.getByRole('img', { name: 'File 1' })).toBeVisible()
  await page.getByRole('button', { name: 'Who and by when' }).click()
  await page.getByRole('dialog').getByLabel('Who will fix it').fill('Rahim')
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Rahim will fix it')).toBeVisible()

  await page.getByLabel('Find words in a report').fill('no such words')
  await expect(page.getByText('No report matches.')).toBeVisible()
  await page.getByLabel('Find words in a report').fill('door seal')
  await expect(page.getByText('Rahim will fix it')).toBeVisible()

  await page.screenshot({ path: '.data/shots/inspection-report-en.png', fullPage: true })
  await page.goto('/')
  await expect(page.getByText('Inspection remarks still open: 1, overdue: 0')).toBeVisible()
  await useArabic(page)
  await page.goto('/compliance/inspection')
  await expect(page.getByText('يعالجها Rahim')).toBeVisible()
  await expectGoodPage(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await expectGoodPage(page)
  await page.screenshot({ path: '.data/shots/inspection-report-ar-phone.png', fullPage: true })
})

test('the report shelf says what is due, and a report is ticked as handed in', async ({ page }) => {
  await signUp(page)
  await page.goto('/compliance/reports')
  await expect(page.getByRole('heading', { name: 'Report shelf' })).toBeVisible()
  const wages = page.getByRole('listitem').filter({ hasText: 'Payroll and wage file' })
  await wages.getByRole('button', { name: 'Mark as handed in' }).click()
  await expect(wages.getByText('Done', { exact: true })).toBeVisible()
  await expectGoodPage(page)
  await page.screenshot({ path: '.data/shots/report-shelf-en.png', fullPage: true })
  await wages.getByRole('link', { name: 'Open: Payroll and wage file' }).click()
  await expect(page).toHaveURL(/team\/payroll/)
  await useArabic(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/compliance/reports')
  await expect(page.getByRole('heading', { name: 'رف التقارير' })).toBeVisible()
  await expectGoodPage(page)
  await page.screenshot({ path: '.data/shots/report-shelf-ar-phone.png', fullPage: true })
})

test('an allergic reaction shows what to do and is followed up', async ({ page }) => {
  await signUp(page)
  await page.goto('/compliance/incidents')
  await page.getByRole('button', { name: 'Report incident' }).click()
  const panel = page.getByRole('dialog')
  await panel.getByRole('button', { name: /llerg/ }).click()
  await expect(panel.getByRole('link', { name: /998/ })).toBeVisible()
  await expect(panel.getByText('Do this now')).toBeVisible()
  await panel.getByLabel('In your own words').fill('Guest reacted to a dessert')
  await panel.getByRole('button', { name: 'Save incident' }).click()
  await page.getByRole('button', { name: /^1\./ }).click()
  await page.getByRole('dialog').getByLabel('Add a note').fill('Called the guest')
  await page.getByRole('button', { name: 'Close incident' }).click()
  await expect(page.getByRole('dialog').getByText('Called the guest')).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click()
  await expect(page.getByRole('row', { name: /dessert.*Closed/ })).toBeVisible()
})

test('a recalled batch is blocked, kept out of the kitchen and thrown away', async ({ page }) => {
  const { branchId } = await signUp(page)
  const [supplierId, chicken] = [crypto.randomUUID(), crypto.randomUUID()]
  await api(page.request, purchasingApi.saveSupplier, {
    branchId,
    params: { id: supplierId },
    body: { name: 'Gulf Poultry', nameAr: 'دواجن الخليج' },
  })
  await api(page.request, stockApi.saveIngredient, {
    branchId,
    params: { id: chicken },
    body: { name: 'Chicken', nameAr: 'دجاج', category: 'poultry', baseUnit: 'g', storage: 'chilled' },
  })
  const receive = (batchCode: string, packs: number) =>
    api(page.request, purchasingApi.receive, {
      branchId,
      body: {
        supplierId,
        lines: [
          {
            ingredientId: chicken,
            packName: '1 kg',
            packQty: 1_000_000,
            packs: packs * 1_000,
            priceFils: 1_800,
            batchCode,
            expiresOn: day(5),
            temperatureTenthC: 30,
          },
        ],
      },
    })
  await receive('LOT-7', 5)
  await receive('LOT-8', 2)

  await page.goto('/compliance/trace')
  await page.getByLabel('Search batch, ingredient or supplier').fill('LOT-7')
  await page.getByRole('button', { name: /Chicken · LOT-7/ }).click()
  const panel = page.getByRole('dialog')
  await expect(panel.getByText('Quantity received: 5 kg')).toBeVisible()
  await panel.getByLabel('Why block this batch?').fill('Recalled by the supplier')
  await panel.getByRole('button', { name: 'Block this batch' }).click()
  await expect(panel.getByText('Blocked', { exact: true })).toBeVisible()

  await panel.getByLabel('What was done').selectOption({ label: 'Thrown away' })
  await panel.getByLabel('Quantity (kg)').fill('4.5')
  await panel.getByRole('button', { name: 'Record action' }).click()
  await expect(panel.getByText(/Thrown away · 4\.5\skg/)).toBeVisible()
  await panel.getByRole('button', { name: 'Close' }).click()
  await expect(page.getByRole('row', { name: /LOT-7.*Blocked/ })).toBeVisible()

  // The other batch stays in use, and the loss is out of stock.
  await expect
    .poll(async () => (await api(page.request, stockApi.list, { branchId }))[0]?.onHandQty)
    .toBe(2_500_000)
  await useArabic(page)
  await page.goto('/compliance/trace')
  await expect(page.getByRole('row', { name: /دجاج · LOT-7.*دواجن الخليج/ })).toBeVisible()
  await expectGoodPage(page)
})

test('a bar logs a refused sale and prints a label in both languages', async ({ page }) => {
  await signUp(page, { venueTypes: ['bar'], alcoholLicensed: true })
  await page.goto('/compliance/alcohol')
  await page.getByRole('button', { name: 'ID check' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Document seen').selectOption('none')
  await dialog.getByLabel('If refusing, why?').selectOption('no_id')
  await dialog.getByRole('button', { name: 'Refuse the sale' }).click()
  await expect(page.getByRole('row', { name: /Refused.*No ID/ })).toBeVisible()

  await page.goto('/print/label')
  await page.getByLabel('Food').fill('Hummus')
  await page.getByRole('button', { name: 'Sesame' }).click()
  const label = page.getByTestId('food-label').first()
  await expect(label).toContainText('Hummus')
  await expect(label).toContainText('Use by')
  await expect(label).toContainText('يُستهلك قبل')
  await expect(label).toContainText('السمسم')
})

const PAGES = [
  '/compliance/licences',
  '/safety',
  '/compliance/safety',
  '/compliance/trace',
  '/compliance/incidents',
  '/compliance/inspection',
  '/compliance/reports',
  '/compliance/alcohol',
  '/print/label',
]
for (const lang of ['en', 'ar'] as const) {
  test(`compliance screens are accessible and fit a phone (${lang})`, async ({ page }) => {
    test.setTimeout(120_000)
    if (lang === 'ar') await useArabic(page)
    const { branchId } = await signUp(page, {
      venueTypes: ['restaurant', 'shisha'],
      alcoholLicensed: true,
      shishaLicensed: true,
    })
    await api(page.request, complianceApi.saveEquipment, {
      branchId,
      params: { id: crypto.randomUUID() },
      body: { kind: 'fridge', name: 'Walk-in' },
    })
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
