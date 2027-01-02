import { catalogApi, complianceApi, identityApi, purchasingApi, stockApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { addDish } from './support/stock-dish.ts'

const sheet = 'name,unit,quantity,price,reorder level\nChicken,kg,6,18,5\nBread roll,pc,100,1,\n'

test('an owner imports stock, costs a dish, records waste and counts', async ({ page }) => {
  test.setTimeout(90_000)
  const { companyId, branchId } = await signUp(page)
  addDish(companyId, 'Chicken sandwich', 'ساندويتش دجاج', 2_625)

  await page.goto('/stock')
  await expect(page.getByText('No ingredients yet')).toBeVisible()
  await page.getByRole('button', { name: 'Import from Excel' }).click()
  await page
    .getByLabel('Excel or CSV file')
    .setInputFiles({ name: 'stock.csv', mimeType: 'text/csv', buffer: Buffer.from(sheet) })
  await page.getByRole('button', { name: 'Import 2 rows' }).click()
  await expect(page.getByRole('row', { name: /Chicken.*6 kg/ })).toBeVisible()

  await page.getByRole('link', { name: 'Recipes and dish costs' }).click()
  await page.getByRole('button', { name: /Chicken sandwich/ }).click()
  const panel = page.getByRole('dialog')
  await panel.getByRole('button', { name: 'Add ingredient' }).click()
  await panel.getByLabel('Ingredient', { exact: true }).selectOption({ label: 'Chicken' })
  await panel.getByLabel('Quantity', { exact: true }).fill('200')
  await panel.getByRole('button', { name: 'Save recipe' }).click()
  await expect(panel.getByText('Cost of one portion: AED 3.60')).toBeVisible()
  // A change set for later waits, and can be called off.
  await panel.getByLabel('Quantity', { exact: true }).fill('250')
  await panel.getByLabel('Starts on').fill('2099-01-01')
  await panel.getByRole('button', { name: 'Save recipe' }).click()
  await panel.getByText('Other versions (1)').click()
  await expect(panel.getByText(/^Starts .*2099/)).toBeVisible()
  await expect(panel.getByText('Cost of one portion: AED 3.60')).toBeVisible()
  await expectGoodPage(page)
  await panel.getByRole('button', { name: 'Cancel this change' }).click()
  await expect(panel.getByText(/Other versions/)).toHaveCount(0)
  await panel.getByRole('button', { name: 'Close' }).click()
  await expect(page.getByRole('row', { name: /Chicken sandwich.*3\.60.*14\.4%/ })).toBeVisible()

  await page.getByRole('link', { name: 'Waste and preparation' }).click()
  await page.getByRole('button', { name: 'Record waste' }).click()
  await panel.getByLabel('What', { exact: true }).selectOption({ label: 'Chicken' })
  await panel.getByLabel('How much', { exact: true }).fill('2')
  await panel.getByLabel('Reason').selectOption('expired')
  await panel.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('row', { name: /Chicken.*Expired/ })).toBeVisible()

  await page.getByRole('link', { name: 'Stock', exact: true }).click()
  await expect(page.getByRole('row', { name: /Chicken.*Running low.*4 kg/ })).toBeVisible()

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/stock/count')
  await page.getByRole('button', { name: 'Count everything' }).click()
  await page.getByLabel('Chicken', { exact: true }).fill('3.5')
  await page.getByLabel('Chicken', { exact: true }).press('Enter')
  await expect(page.getByText('1 of 2 counted')).toBeVisible()
  await expectGoodPage(page)
  await page.reload()
  await expect(page.getByLabel('Chicken', { exact: true })).toHaveValue('3.5')
  await page.getByLabel('Bread roll', { exact: true }).fill('100')
  await page.getByLabel('Bread roll', { exact: true }).press('Enter')
  await expect(page.getByText('2 of 2 counted')).toBeVisible()
  await page.getByRole('button', { name: 'Finish and send for approval' }).click()
  await page.setViewportSize({ width: 1366, height: 768 })
  await page.getByRole('row', { name: /Waiting for approval/ }).click()
  await expect(page.getByRole('row', { name: /Chicken.*3\.5 kg/ })).toBeVisible()
  await page.getByRole('button', { name: 'Approve count' }).click()
  await expect(page.getByText('Approved', { exact: true })).toBeVisible()
  const stock = await api(page.request, stockApi.list, { branchId })
  expect(stock.find((s) => s.name === 'Chicken')?.onHandQty).toBe(3_500_000)
})

test('a branch refuses warm goods with a picture, and the sender sees why', async ({ page }) => {
  const { branchId } = await signUp(page)
  const { id: other } = await api(page.request, identityApi.createBranch, {
    body: { name: 'Downtown', emirate: 'DXB', venueTypes: ['restaurant'] },
  })
  await api(page.request, stockApi.importRows, {
    branchId,
    body: { rows: [{ name: 'Chicken', unit: 'kg', openingQty: 6, openingPrice: 18 }] },
  })
  const [chicken] = await api(page.request, stockApi.list, { branchId })
  await api(page.request, stockApi.createTransfer, {
    branchId,
    body: {
      direction: 'send',
      otherBranchId: other,
      lines: [{ ingredientId: chicken?.id ?? '', qty: 2_000_000 }],
    },
  })

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/stock/transfers')
  await page.evaluate((id) => localStorage.setItem('mf.branch', id), other)
  await page.reload()
  await page.getByRole('button', { name: 'Refuse the goods' }).click()
  const dialog = page.getByRole('dialog')
  const confirm = dialog.getByRole('button', { name: 'Refuse all of it' })
  await expect(confirm).toBeDisabled()
  await dialog.getByLabel('What is wrong?').fill('The chicken is warm')
  await dialog.getByLabel('Take a picture').setInputFiles({
    name: 'warm.png',
    mimeType: 'image/png',
    buffer: await page.screenshot({ clip: { x: 0, y: 0, width: 80, height: 80 } }),
  })
  await expect(dialog.getByRole('img', { name: 'Picture 1' })).toBeVisible()
  await expectGoodPage(page)
  await confirm.click()
  await expect(page.getByText('Cancelled', { exact: true })).toBeVisible()

  await page.evaluate((id) => localStorage.setItem('mf.branch', id), branchId)
  await page.setViewportSize({ width: 1366, height: 768 })
  await page.reload()
  await expect(page.getByText('Huda: The chicken is warm')).toBeVisible()
  await expect(page.getByRole('img', { name: 'Picture 1' })).toBeVisible()
  await expectGoodPage(page)
  const stock = await api(page.request, stockApi.list, { branchId })
  expect(stock[0]?.onHandQty).toBe(6_000_000)
})

for (const lang of ['en', 'ar'] as const) {
  test(`stock pages are usable on a desk and a phone in ${lang}`, async ({ page }) => {
    test.setTimeout(120_000)
    if (lang === 'ar') await useArabic(page)
    const { companyId, branchId } = await signUp(page)
    const dish = addDish(companyId, 'Chicken sandwich', 'ساندويتش دجاج', 2_625)
    await api(page.request, stockApi.importRows, {
      branchId,
      body: {
        rows: [
          { name: 'Chicken', nameAr: 'دجاج', unit: 'kg', openingQty: 4, openingPrice: 18, reorderLevel: 5 },
        ],
      },
    })
    const [chicken] = await api(page.request, stockApi.list, { branchId })
    await api(page.request, stockApi.saveRecipe, {
      branchId,
      params: { kind: 'item', id: dish },
      body: { outputQty: 1_000, lines: [{ ingredientId: chicken?.id ?? '', qty: 200_000 }] },
    })
    await api(page.request, stockApi.recordUsage, {
      branchId,
      body: { kind: 'waste', ingredientId: chicken?.id, qty: 100_000, reason: 'spoiled' },
    })
    const paths = [
      '/stock',
      `/stock?item=${chicken?.id}`,
      '/stock/recipes',
      `/stock/recipes?dish=${dish}`,
      '/stock/count',
      '/stock/log',
      '/stock/transfers',
      '/stock/decide',
      '/stock/usage',
      '/stock/menu-engineering',
    ]
    for (const size of [
      { width: 1366, height: 768 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(size)
      for (const path of paths) {
        await page.goto(path)
        await expect(page.locator('h1').first()).toBeVisible()
        await expect(page.getByText(lang === 'ar' ? 'جارٍ التحميل' : 'Loading')).toHaveCount(0)
        await expectGoodPage(page)
      }
    }
  })
}

test('an owner joins an ingredient that was entered twice under two names', async ({ page }) => {
  const { branchId } = await signUp(page)
  await api(page.request, stockApi.importRows, {
    branchId,
    body: {
      rows: [
        { name: 'Mozzarella', unit: 'kg', openingQty: 3, openingPrice: 30 },
        { name: 'Mozzarella cheese', unit: 'kg', openingQty: 2, openingPrice: 30 },
      ],
    },
  })
  await page.goto('/stock/decide')
  await expect(page.getByText('Nothing to decide')).toBeVisible()
  await page.getByLabel('Keep', { exact: true }).selectOption({ label: 'Mozzarella' })
  await page.getByLabel('Join into it').selectOption({ label: 'Mozzarella cheese' })
  await expectGoodPage(page)
  await page.getByRole('button', { name: 'Join into one' }).click()
  await page.goto('/stock')
  await expect(page.getByRole('row', { name: /Mozzarella.*5\skg/ })).toBeVisible()
  await expect(page.getByRole('row', { name: /Mozzarella cheese/ })).toHaveCount(0)
})

test('the photo taken of wasted food can be seen again', async ({ page }) => {
  const { branchId } = await signUp(page)
  await api(page.request, stockApi.importRows, {
    branchId,
    body: { rows: [{ name: 'Chicken', unit: 'kg', openingQty: 6 }] },
  })
  await page.goto('/stock/log')
  await page.getByRole('button', { name: 'Record waste' }).click()
  const panel = page.getByRole('dialog')
  await panel.getByLabel('What', { exact: true }).selectOption({ label: 'Chicken' })
  await panel.getByLabel('How much', { exact: true }).fill('1')
  await panel.getByLabel('Reason').selectOption('spoiled')
  await panel.locator('input[type="file"]').setInputFiles({
    name: 'bin.png',
    mimeType: 'image/png',
    buffer: await page.screenshot({ clip: { x: 0, y: 0, width: 80, height: 80 } }),
  })
  await panel.getByRole('button', { name: 'Save' }).click()
  const photo = page.getByRole('link', { name: 'See the photo' })
  await expect(photo).toBeVisible()
  const opened = await page.request.get((await photo.getAttribute('href')) ?? '')
  expect(opened.headers()['content-type']).toContain('image/')
  await expectGoodPage(page)
})

for (const lang of ['en', 'ar'] as const) {
  test(`a count on a phone keeps going without a connection and sends later, in ${lang}`, async ({
    page,
  }) => {
    test.setTimeout(90_000)
    if (lang === 'ar') await useArabic(page)
    const t =
      lang === 'en'
        ? {
            all: 'Count everything',
            arrange: 'Change the order',
            done: 'Done',
            up: 'Move Rice up',
            code: 'Barcode',
            which: /Which item has the code/,
            waiting: /Kept on this phone until the connection is back: 1/,
            counted: '1 of 2 counted',
          }
        : {
            all: 'جرد كل شيء',
            arrange: 'تغيير الترتيب',
            done: 'تم',
            up: 'نقل Rice إلى الأعلى',
            code: 'الباركود',
            which: /أي مكوّن يحمل الرمز/,
            waiting: /محفوظة على هذا الهاتف حتى يعود الاتصال: 1/,
            counted: '',
          }
    const { branchId } = await signUp(page)
    for (const name of ['Flour', 'Rice']) {
      await api(page.request, stockApi.saveIngredient, {
        branchId,
        params: { id: crypto.randomUUID() },
        body: { name, category: 'dry', baseUnit: 'g', storage: 'ambient' },
      })
    }
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/stock/count')
    await page.getByRole('button', { name: t.all }).click()
    const rows = page.locator('li[id^="count-"] span.text-lg')
    await expect(rows).toHaveText(['Flour', 'Rice'])

    // The walking order of the shelf.
    await page.getByRole('button', { name: t.arrange }).click()
    await page.getByRole('button', { name: t.up }).click()
    await page.getByRole('button', { name: t.done, exact: true }).click()
    await expect(rows).toHaveText(['Rice', 'Flour'])

    // A code nobody knows yet is asked about once, then leads straight to its line.
    const code = page.getByLabel(t.code, { exact: true })
    await code.fill('6291001234567')
    await code.press('Enter')
    await page.getByLabel(t.which).selectOption({ label: 'Flour' })
    await expect(page.getByLabel('Flour', { exact: true })).toBeFocused()
    await page.getByLabel('Rice', { exact: true }).focus()
    await code.fill('6291001234567')
    await code.press('Enter')
    await expect(page.getByLabel('Flour', { exact: true })).toBeFocused()
    await expectGoodPage(page)

    // Into the cold room: no signal.
    await page.context().setOffline(true)
    await page.getByLabel('Rice', { exact: true }).fill('4')
    await page.getByLabel('Rice', { exact: true }).press('Enter')
    await expect(page.getByText(t.waiting)).toBeVisible()
    if (t.counted) await expect(page.getByText(t.counted)).toBeVisible()
    await page.context().setOffline(false)
    await expect(page.getByText(t.waiting)).toHaveCount(0, { timeout: 20_000 })
    await page.reload()
    await expect(page.getByLabel('Rice', { exact: true })).toHaveValue('4')
  })
}

test('a substitute is agreed, put in use, and the kitchen is warned of its allergen', async ({ page }) => {
  const { companyId, branchId } = await signUp(page)
  const dishId = addDish(companyId, 'Latte', 'لاتيه', 2_000)
  const ingredient = async (name: string, allergens: ('milk' | 'tree_nuts')[]) => {
    const id = crypto.randomUUID()
    await api(page.request, stockApi.saveIngredient, {
      branchId,
      params: { id },
      body: { name, category: 'drinks', baseUnit: 'ml', allergens },
    })
    return id
  }
  const milk = await ingredient('Milk', ['milk'])
  await ingredient('Almond drink', ['tree_nuts'])
  await api(page.request, stockApi.saveRecipe, {
    branchId,
    params: { kind: 'item', id: dishId },
    body: { outputQty: 1_000, lines: [{ ingredientId: milk, qty: 200_000 }] },
  })

  await page.goto('/stock/substitutes')
  await page.getByRole('button', { name: 'Add a substitute' }).click()
  const panel = page.getByRole('dialog')
  await panel.getByLabel('Instead of').selectOption({ label: 'Milk' })
  await panel.getByLabel('Use', { exact: true }).selectOption({ label: 'Almond drink' })
  await panel.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText(/Latte: adds .*nuts/i)).toBeVisible()
  await page.getByRole('button', { name: 'Use it now' }).click()
  await expect(panel.getByText(/Latte: adds/)).toBeVisible()
  await panel.getByRole('button', { name: 'Use it now' }).click()
  await expect(page.getByText(/In use since/)).toBeVisible()
  await expectGoodPage(page)

  await page.goto('/pos/kitchen')
  await expect(page.getByRole('note').filter({ hasText: 'Almond drink instead of Milk' })).toBeVisible()
  await expectGoodPage(page)
})

test('an open bottle is weighed on the count sheet', async ({ page }) => {
  const { branchId } = await signUp(page)
  const id = crypto.randomUUID()
  await api(page.request, stockApi.saveIngredient, {
    branchId,
    params: { id },
    body: {
      name: 'Gin',
      category: 'alcohol',
      baseUnit: 'ml',
      bottleQty: 700_000,
      bottleFullG: 1_200,
      bottleTareG: 500,
    },
  })
  await page.goto('/stock/count')
  await page.getByRole('button', { name: 'Count everything' }).click()
  await page.getByLabel('Gin', { exact: true }).fill('2')
  await page.getByLabel('Gin', { exact: true }).press('Enter')
  await page.getByLabel('Open bottle of Gin on the scale (g)').fill('850')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  // Two full bottles and half of one.
  await expect(page.getByLabel('Gin', { exact: true })).toHaveValue('2.5')
  await expectGoodPage(page)
})

test('tonight’s count asks for what is used, and a number can be said aloud', async ({ page }) => {
  // The browser's own hearing, played by a stand-in: it always hears the same words.
  await page.addInitScript(() => {
    class Heard {
      lang = ''
      onresult: (e: unknown) => void = () => {}
      onend: () => void = () => {}
      start() {
        this.onresult({ results: [[{ transcript: '3 and a half' }]] })
        this.onend()
      }
    }
    Object.assign(window, { SpeechRecognition: Heard })
  })
  const { branchId } = await signUp(page)
  const id = crypto.randomUUID()
  await api(page.request, stockApi.saveIngredient, {
    branchId,
    params: { id },
    body: { name: 'Lemons', category: 'vegetables', baseUnit: 'pc' },
  })
  await api(page.request, stockApi.recordUsage, {
    branchId,
    body: { kind: 'waste', ingredientId: id, qty: 2_000, reason: 'spoiled' },
  })
  await page.goto('/stock/count')
  await page.getByRole('button', { name: 'Only what matters tonight' }).click()
  await page.getByRole('button', { name: 'Say how much Lemons there is' }).click()
  await expect(page.getByLabel('Lemons', { exact: true })).toHaveValue('3.5')
  await expect(page.getByText('1 of 1 counted')).toBeVisible()
  await expectGoodPage(page)
})

test('what spoils tomorrow is shown with a dish to offer, and the offer reaches the menu', async ({
  page,
}) => {
  const { companyId, branchId } = await signUp(page)
  const dish = addDish(companyId, 'Chicken sandwich', 'ساندويتش دجاج', 4_000)
  const chickenId = crypto.randomUUID()
  await api(page.request, stockApi.saveIngredient, {
    branchId,
    params: { id: chickenId },
    body: { name: 'Chicken', category: 'poultry', baseUnit: 'g' },
  })
  await api(page.request, stockApi.saveRecipe, {
    branchId,
    params: { kind: 'item', id: dish },
    body: { outputQty: 1_000, lines: [{ ingredientId: chickenId, qty: 200_000 }] },
  })
  const supplierId = crypto.randomUUID()
  await api(page.request, purchasingApi.saveSupplier, {
    branchId,
    params: { id: supplierId },
    body: { name: 'Poultry' },
  })
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)
  await api(page.request, purchasingApi.receive, {
    branchId,
    body: {
      supplierId,
      lines: [
        {
          ingredientId: chickenId,
          packName: '1 kg',
          packQty: 1_000_000,
          packs: 1_000,
          priceFils: 1_800,
          temperatureTenthC: 30,
          expiresOn: tomorrow,
        },
      ],
    },
  })
  await page.goto('/stock/today')
  const row = page.getByRole('listitem', { name: 'Chicken sandwich' })
  await expect(row.getByText('Enough for 5 portions')).toBeVisible({ timeout: 15_000 })
  await expectGoodPage(page)
  await row.getByRole('button', { name: 'Offer it today' }).click()
  await expect(row.getByText('On the menu at this price until tonight.')).toBeVisible()
  const menu = await api(page.request, catalogApi.sellableMenu, { branchId, query: { channel: 'counter' } })
  expect(menu.items.find((i) => i.id === dish)).toMatchObject({ priceFils: 3_200, usualPriceFils: 4_000 })
})

test('a portion is weighed at the pass and the difference shows by dish', async ({ page }) => {
  const { companyId, branchId } = await signUp(page)
  const dish = addDish(companyId, 'Chicken sandwich', 'ساندويتش دجاج', 4_000)
  const chickenId = crypto.randomUUID()
  await api(page.request, stockApi.saveIngredient, {
    branchId,
    params: { id: chickenId },
    body: { name: 'Chicken', category: 'poultry', baseUnit: 'g' },
  })
  await api(page.request, stockApi.saveRecipe, {
    branchId,
    params: { kind: 'item', id: dish },
    body: { outputQty: 1_000, lines: [{ ingredientId: chickenId, qty: 200_000 }] },
  })
  await page.goto('/portion-check')
  await page.getByLabel('Weight (g)').fill('240')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('40 g more than the recipe')).toBeVisible()
  await expectGoodPage(page)
  await page.goto('/stock/portions')
  await expect(page.getByRole('row', { name: /Chicken sandwich.*\+20%/ })).toBeVisible()
})

test('a fridge reads too warm: what is inside, what it is worth and what to move first', async ({ page }) => {
  const { branchId } = await signUp(page)
  await api(page.request, stockApi.importRows, {
    body: {
      rows: [
        { name: 'Chicken', unit: 'kg', openingQty: 6, openingPrice: 18 },
        { name: 'Milk', unit: 'l', openingQty: 10, openingPrice: 5 },
      ],
    },
    branchId,
  })
  for (const ingredient of await api(page.request, stockApi.list, { branchId })) {
    await api(page.request, stockApi.saveIngredient, {
      params: { id: ingredient.id },
      body: { name: ingredient.name, category: 'other', baseUnit: ingredient.baseUnit, storage: 'chilled' },
    })
  }
  const fridge = newId()
  await api(page.request, complianceApi.saveEquipment, {
    params: { id: fridge },
    body: { kind: 'fridge', name: 'Walk-in fridge' },
    branchId,
  })

  await page.goto('/stock/cold')
  await expect(page.getByText('Every fridge and freezer read within its limit')).toBeVisible()
  // Read at the fridge while the page is open: it appears by itself.
  await api(page.request, complianceApi.record, {
    body: { kind: 'fridge', equipmentId: fridge, tempTenthC: 90, correctiveAction: 'Called for repair' },
    branchId,
  })
  await expect(page.getByRole('heading', { name: 'Walk-in fridge' })).toBeVisible()
  await expect(page.getByText(/Food above 5 °C is thrown away at/)).toBeVisible()
  await expect(page.getByText('Called for repair')).toBeVisible()
  await expect(page.getByRole('row', { name: /Chicken/ })).toContainText('108.00')
  await expect(page.getByText(/At risk: .*158\.00/)).toBeVisible()
  await page.getByLabel('Storage place of this unit').selectOption({ index: 1 })
  await expect(page.getByLabel('Storage place of this unit')).not.toHaveValue('')
  await expectGoodPage(page)

  await useArabic(page)
  await page.goto('/stock/cold')
  await expect(page.getByRole('heading', { name: 'حرارة مرتفعة' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Walk-in fridge' })).toBeVisible()
  await expectGoodPage(page)
})

test('waste saved again after a lost answer is booked once, and a changed one says what is there', async ({
  page,
}) => {
  const { branchId } = await signUp(page)
  await api(page.request, stockApi.importRows, {
    branchId,
    body: { rows: [{ name: 'Chicken', unit: 'kg', openingQty: 6 }] },
  })
  await page.goto('/stock/log')
  await page.getByRole('button', { name: 'Record waste' }).click()
  const panel = page.getByRole('dialog')
  await panel.getByLabel('What', { exact: true }).selectOption({ label: 'Chicken' })
  await panel.getByLabel('How much', { exact: true }).fill('1')
  await panel.getByLabel('Reason').selectOption('spoiled')
  // The server records it, the answer never arrives.
  await page.route('**/api/stock/usage', async (route) => {
    await route.fetch()
    await route.abort()
  })
  await panel.getByRole('button', { name: 'Save' }).click()
  await expect(panel.getByRole('alert')).toBeVisible()
  await page.unroute('**/api/stock/usage')

  await panel.getByLabel('How much', { exact: true }).fill('2')
  await panel.getByRole('button', { name: 'Save' }).click()
  await expect(panel.getByText('This was already recorded')).toBeVisible()
  await expect(panel.getByRole('button', { name: 'Save' })).toBeDisabled()
  expect(await api(page.request, stockApi.log, { branchId })).toHaveLength(1)
})

test('waste whose answer was lost is asked about when the form is opened anew', async ({ page }) => {
  const { branchId } = await signUp(page)
  await api(page.request, stockApi.importRows, {
    branchId,
    body: { rows: [{ name: 'Chicken', unit: 'kg', openingQty: 6 }] },
  })
  const record = async () => {
    await page.getByRole('button', { name: 'Record waste' }).click()
    const panel = page.getByRole('dialog')
    await panel.getByLabel('What', { exact: true }).selectOption({ label: 'Chicken' })
    await panel.getByLabel('How much', { exact: true }).fill('1')
    await panel.getByLabel('Reason').selectOption('spoiled')
    await panel.getByRole('button', { name: 'Save' }).click()
    return panel
  }
  const booked = async () => (await api(page.request, stockApi.log, { branchId })).length
  await page.goto('/stock/log')
  await page.route('**/api/stock/usage', async (route) => {
    await route.fetch()
    await route.abort()
  })
  await expect((await record()).getByRole('alert')).toBeVisible()
  await page.unroute('**/api/stock/usage')
  await page.reload()

  let panel = await record()
  await expect(panel.getByText(/This was saved at .+ by .+: is this another one\?/)).toBeVisible()
  expect(await booked()).toBe(1)
  await expectGoodPage(page)
  await panel.getByRole('button', { name: 'No, it is the same one' }).click()
  await expect(panel).toBeHidden()
  expect(await booked()).toBe(1)

  // Its answer is known now, so a real second one is simply saved.
  await record()
  await expect(page.getByRole('dialog')).toBeHidden()
  expect(await booked()).toBe(2)

  // Another screen's identical one: asked, and saved when said to be another.
  await page.evaluate(() => localStorage.removeItem('mf.seen'))
  panel = await record()
  await panel.getByRole('button', { name: 'Yes, save another one' }).click()
  await expect(panel).toBeHidden()
  expect(await booked()).toBe(3)
})

test('the photo buttons speak Arabic, and a count says what was left out', async ({ page }) => {
  await useArabic(page)
  const { branchId } = await signUp(page)
  await api(page.request, stockApi.importRows, {
    branchId,
    body: {
      rows: [
        { name: 'Chicken', unit: 'kg', openingQty: 6 },
        { name: 'Rice', unit: 'kg', openingQty: 2 },
      ],
    },
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/stock/log')
  await page.getByRole('button', { name: 'تسجيل هدر' }).click()
  const panel = page.getByRole('dialog')
  await expect(panel.getByRole('button', { name: 'التقاط صورة' })).toBeVisible()
  await expect(panel.locator('input[type="file"]')).toBeHidden()
  await page.goto('/purchasing/receive')
  await page.getByRole('button', { name: 'توريد بدون أمر شراء' }).click()
  await expect(page.getByRole('button', { name: 'التقاط صورة' })).toBeVisible()

  await page.goto('/stock/count')
  await page.getByRole('button', { name: 'جرد كل شيء' }).click()
  await page.getByRole('textbox', { name: 'Chicken' }).fill('6')
  await page.getByRole('textbox', { name: 'Chicken' }).press('Enter')
  await expect(page.getByText('لم يُجرد: 1. تبقى الكمية كما هي في الدفاتر.')).toBeVisible()
  await expectGoodPage(page)
})
