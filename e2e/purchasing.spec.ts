import { identityApi, purchasingApi, stockApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { sentOrderLink } from './support/order-link.ts'

const chicken = {
  name: 'Chicken',
  nameAr: 'دجاج',
  category: 'poultry',
  baseUnit: 'g',
  storage: 'chilled',
} as const

test('an owner orders what is low, receives it and enters the bill', async ({ page }) => {
  test.setTimeout(90_000)
  const { branchId } = await signUp(page)
  const id = crypto.randomUUID()
  await api(page.request, stockApi.saveIngredient, {
    branchId,
    params: { id },
    body: chicken,
  })
  await api(page.request, stockApi.saveLevel, {
    branchId,
    params: { id },
    body: { reorderQty: 5_000_000 },
  })

  await page.goto('/purchasing/suppliers')
  await expect(page.getByText('No suppliers yet')).toBeVisible()
  await page.getByRole('button', { name: 'Add supplier' }).first().click()
  const panel = page.getByRole('dialog')
  await panel.getByLabel('Name', { exact: true }).fill('Emirates Poultry')
  await panel.getByLabel('Tax registration number').fill('100000000000003')
  await panel.getByRole('button', { name: 'Save' }).click()
  await page.getByRole('button', { name: 'Emirates Poultry' }).click()
  await panel.getByRole('tab', { name: 'Price list' }).click()
  await panel.getByLabel('Ingredient').selectOption({ label: 'Chicken' })
  await panel.getByLabel('Price of one pack').fill('18')
  await panel.getByRole('button', { name: 'Add price' }).click()
  await expect(panel.getByRole('listitem').filter({ hasText: '18.00' })).toBeVisible()
  await panel.getByRole('button', { name: 'Close' }).click()

  await page.getByRole('link', { name: 'Purchase orders' }).click()
  await page.getByRole('button', { name: 'Prepare this order' }).click()
  await panel.getByRole('button', { name: /Save order/ }).click()
  await expect(page.getByText('Ready to send')).toBeVisible()
  await page.getByRole('link', { name: 'Printable page' }).click()
  await expect(page.getByRole('heading', { name: 'Purchase order 1' })).toBeVisible()
  await expectGoodPage(page)

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/purchasing/receive')
  await page.getByRole('button', { name: /Order 1/ }).click()
  await page.getByLabel('Temperature (°C)').fill('3')
  await page.getByLabel('Expiry date').fill('2030-01-05')
  await expectGoodPage(page)
  await page.getByRole('button', { name: 'Save delivery' }).click()
  await expect(page.getByText('No bill yet')).toBeVisible()
  await page.setViewportSize({ width: 1366, height: 768 })

  await page.goto('/purchasing/bills')
  await page.getByRole('button', { name: 'Enter a bill' }).click()
  await panel.getByLabel('Supplier').selectOption({ label: 'Emirates Poultry' })
  await panel.getByLabel('Bill number').fill('EP-1001')
  await panel.getByRole('checkbox', { name: /Delivery of/ }).check()
  await panel.getByRole('button', { name: /Save bill/ }).click()
  await expect(page.getByRole('row', { name: /Emirates Poultry.*EP-1001.*To pay/ })).toBeVisible()
  const [stock] = await api(page.request, stockApi.list, { branchId })
  expect(stock?.onHandQty).toBeGreaterThanOrEqual(5_000_000)
})

test('an owner sends an order by email and the supplier confirms it', async ({ page, browser }) => {
  // Its own address, so that the mail of this test is told apart from any other's.
  const address = `orders-${crypto.randomUUID()}@poultry.example.com`
  const { branchId } = await signUp(page)
  const ingredientId = crypto.randomUUID()
  const supplierId = crypto.randomUUID()
  await api(page.request, stockApi.saveIngredient, { branchId, params: { id: ingredientId }, body: chicken })
  await api(page.request, purchasingApi.saveSupplier, {
    branchId,
    params: { id: supplierId },
    body: { name: 'Emirates Poultry', email: address, phone: '0501234567' },
  })
  await api(page.request, purchasingApi.createOrder, {
    branchId,
    body: {
      supplierId,
      lines: [{ ingredientId, packName: 'Box 10 kg', packQty: 10_000_000, priceFils: 18_000, packs: 2_000 }],
    },
  })

  await page.goto('/purchasing/orders')
  await page.getByText('Manager approval', { exact: true }).click()
  await page.getByLabel('Bills above the ordered price by more than (%)').fill('5')
  await page.getByRole('button', { name: 'Save' }).first().click()
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
  await page.reload()
  await page.getByText('Manager approval', { exact: true }).click()
  await expect(page.getByLabel('Bills above the ordered price by more than (%)')).toHaveValue('5')
  // Nothing is connected yet: the person can still open a chat by hand.
  await expect(page.getByRole('link', { name: 'Open in WhatsApp' })).toHaveAttribute(
    'href',
    /wa\.me\/971501234567/,
  )
  await page.getByText('Sending orders').click()
  await page.getByLabel('Email service', { exact: true }).selectOption('test')
  await page.getByLabel('Send from this email').fill('shop@palm.example.com')
  await page.getByRole('button', { name: 'Save' }).last().click()
  await page.getByRole('button', { name: 'Send by email' }).click()
  await expect(page.getByText(/Email to .*: sent$/)).toBeVisible({ timeout: 15_000 })
  await expectGoodPage(page)

  const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const supplier = await context.newPage()
  await supplier.goto(new URL(sentOrderLink(address), page.url()).href)
  await expect(supplier.getByRole('heading', { name: 'Order 1' })).toBeVisible()
  await expect(supplier.getByText('2 x Box 10 kg')).toBeVisible()
  await expectGoodPage(supplier)
  await supplier.getByRole('button', { name: 'We have this order' }).click()
  await expect(supplier.getByText('The restaurant can see that you have it.')).toBeVisible()
  await context.close()
  await expect(page.getByText(/confirmed by the supplier/)).toBeVisible({ timeout: 15_000 })
})

test('an owner photographs a bill, checks what was read and saves it', async ({ page }) => {
  const { branchId } = await signUp(page)
  const ingredientId = crypto.randomUUID()
  await api(page.request, stockApi.saveIngredient, {
    branchId,
    params: { id: ingredientId },
    body: { ...chicken, name: 'Chicken breast' },
  })
  await api(page.request, purchasingApi.saveSupplier, {
    branchId,
    params: { id: crypto.randomUUID() },
    body: { name: 'Emirates Poultry', trn: '100000000000003' },
  })

  await page.goto('/purchasing/bills')
  // Before any reading service is set up, a PDF is read from its own text.
  const billing = await page.context().newPage()
  await billing.setContent(`<h2>Emirates Poultry</h2><p>TRN: 100000000000003</p>
    <p>Invoice No: EP-8 Invoice Date: 02/06/2026</p>
    <table cellpadding="8"><tr><th>Description</th><th>Qty</th><th>Unit</th><th>Price</th><th>Amount</th></tr>
    <tr><td>Chicken breast</td><td>10</td><td>kg</td><td>18.00</td><td>180.00</td></tr></table>
    <p>Subtotal 180.00</p><p>VAT 5% 9.00</p><p>Total incl. VAT 189.00</p>`)
  const pdf = await billing.pdf()
  await billing.close()
  await page
    .getByLabel('Read from a photo or PDF')
    .setInputFiles({ name: 'ep-8.pdf', mimeType: 'application/pdf', buffer: pdf })
  await expect(page.getByLabel('Bill number')).toHaveValue('EP-8', { timeout: 20_000 })
  await expect(page.getByText('Filled from the text inside the PDF.')).toBeVisible()
  await expect(page.getByLabel('Ingredient')).toHaveValue(ingredientId)
  await expect(page.getByLabel('Amount without VAT')).toHaveValue('180.00')
  await expect(page.locator('iframe[title="The bill"]')).toHaveAttribute('src', /^blob:/)
  await expectGoodPage(page)
  await page.getByRole('button', { name: 'Throw away' }).click()

  await page.getByText('Reading bills').click()
  await page.getByLabel('Reading service').selectOption('test')
  await page.getByRole('button', { name: 'Save' }).click()
  const bill =
    'Supplier: Emirates Poultry\nNumber: EP-9\nDate: 2026-06-01\nLine: Chicken breast | 12 | kg | 216.00 | 0\nTotal: 240.00'
  await page
    .getByLabel('Read from a photo or PDF')
    .setInputFiles({ name: 'bill.txt', mimeType: 'text/plain', buffer: Buffer.from(bill) })

  await expect(page.getByRole('heading', { name: 'Check the bill' })).toBeVisible()
  await expect(page.getByLabel('Bill number')).toHaveValue('EP-9', { timeout: 20_000 })
  await expect(page.getByLabel('Supplier')).toHaveValue(/.+/)
  await expect(page.getByLabel('Ingredient')).toHaveValue(ingredientId)
  // The paper says 240 but its line is 216: shown, and the person decides.
  await expect(page.getByText(/bill total says AED.240\.00/)).toBeVisible()
  await expectGoodPage(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await expectGoodPage(page)
  await page.getByRole('button', { name: /Save bill/ }).click()
  await expect(page.getByRole('row', { name: /Emirates Poultry.*EP-9/ })).toBeVisible()

  // A PDF shows beside its reading too, and the browser's security rules allow it.
  await page
    .getByLabel('Read from a photo or PDF')
    .setInputFiles({ name: 'bill.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF') })
  await expect(page.locator('iframe[title="The bill"]')).toHaveAttribute('src', /^blob:/)
  await expect(page.getByLabel('Bill number')).toHaveValue('PRACTICE-1', { timeout: 20_000 })
  await page.getByRole('button', { name: 'Throw away' }).click()
  await expect(page.getByRole('row', { name: /Emirates Poultry.*EP-9/ })).toBeVisible()
})

test('a delivery photo can be seen again, and a suggestion says why that supplier', async ({ page }) => {
  const { branchId } = await signUp(page)
  const ingredientId = crypto.randomUUID()
  await api(page.request, stockApi.saveIngredient, { branchId, params: { id: ingredientId }, body: chicken })
  await api(page.request, stockApi.saveLevel, {
    branchId,
    params: { id: ingredientId },
    body: { reorderQty: 50_000_000 },
  })
  for (const [name, priceFils] of [
    ['Emirates Poultry', 18_000],
    ['Dear Foods', 24_000],
  ] as const) {
    const id = crypto.randomUUID()
    await api(page.request, purchasingApi.saveSupplier, { branchId, params: { id }, body: { name } })
    await api(page.request, purchasingApi.savePrice, {
      branchId,
      params: { id },
      body: { ingredientId, packName: 'Box 10 kg', packQty: 10_000_000, priceFils },
    })
  }
  await page.goto('/purchasing/receive')
  await page.getByRole('button', { name: 'Delivery without an order' }).click()
  await page.getByLabel('Supplier').selectOption({ label: 'Emirates Poultry' })
  await page.getByLabel('Ingredient').selectOption({ label: 'Chicken' })
  await page.getByLabel('Packs accepted').fill('1')
  await page.getByLabel('Price of one pack, without VAT').fill('18')
  await page.getByLabel('Temperature (°C)').fill('3')
  await page.getByLabel('Photo of the delivery note').setInputFiles({
    name: 'note.png',
    mimeType: 'image/png',
    buffer: await page.screenshot({ clip: { x: 0, y: 0, width: 80, height: 80 } }),
  })
  await page.getByRole('button', { name: 'Save delivery' }).click()
  const photo = page.getByRole('link', { name: 'Photo', exact: true })
  await expect(photo).toBeVisible()
  const opened = await page.request.get((await photo.getAttribute('href')) ?? '')
  expect(opened.headers()['content-type']).toContain('image/')

  await page.goto('/purchasing/orders')
  await expect(page.getByText('Cheapest of 2 suppliers. Dear Foods asks 33% more.')).toBeVisible()
  await expectGoodPage(page)
})

test('a store keeper receives a substitute against the ordered line', async ({ page }) => {
  const { branchId } = await signUp(page)
  const [breast, thigh, supplierId] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()]
  for (const [id, name] of [
    [breast, 'Chicken'],
    [thigh, 'Chicken thigh'],
  ] as const) {
    await api(page.request, stockApi.saveIngredient, { branchId, params: { id }, body: { ...chicken, name } })
  }
  await api(page.request, purchasingApi.saveSupplier, {
    branchId,
    params: { id: supplierId },
    body: { name: 'Emirates Poultry' },
  })
  await api(page.request, purchasingApi.createOrder, {
    branchId,
    body: {
      supplierId,
      lines: [
        { ingredientId: breast, packName: 'Box 10 kg', packQty: 10_000_000, priceFils: 18_000, packs: 1_000 },
      ],
    },
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/purchasing/receive')
  await page.getByRole('button', { name: /Order 1/ }).click()
  await page.getByRole('button', { name: 'Something else came instead' }).click()
  await page.getByLabel('Ingredient').selectOption({ label: 'Chicken thigh' })
  await expect(page.getByText(/Instead of Chicken\./)).toBeVisible()
  await page.getByLabel('Temperature (°C)').fill('3')
  await page.getByLabel('Batch number').fill('T-1')
  await expectGoodPage(page)
  await page.getByRole('button', { name: 'Save delivery' }).click()
  await expect(page.getByText('No bill yet')).toBeVisible()
  await page.goto('/purchasing/orders')
  await expect(page.getByText('Chicken thigh came instead')).toBeVisible()
})

test('an owner makes an order repeat every Monday and stops it again', async ({ page }) => {
  const { branchId } = await signUp(page)
  const [ingredientId, supplierId] = [crypto.randomUUID(), crypto.randomUUID()]
  await api(page.request, stockApi.saveIngredient, { branchId, params: { id: ingredientId }, body: chicken })
  await api(page.request, purchasingApi.saveSupplier, {
    branchId,
    params: { id: supplierId },
    body: { name: 'Emirates Poultry' },
  })
  await api(page.request, purchasingApi.createOrder, {
    branchId,
    body: {
      supplierId,
      lines: [{ ingredientId, packName: 'Box 10 kg', packQty: 10_000_000, priceFils: 18_000, packs: 2_000 }],
    },
  })
  await page.goto('/purchasing/orders')
  await page.getByRole('button', { name: 'Repeat this order' }).click()
  const dialog = page.getByRole('dialog')
  // Before a day is picked: a chip fades into its colour, and a check mid-fade reads a colour that is never seen.
  await expectGoodPage(page)
  const monday = dialog.getByRole('button', { name: 'Monday' })
  await monday.click()
  await expect(monday).toHaveAttribute('aria-pressed', 'true')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('2 x Box 10 kg Chicken')).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  await expectGoodPage(page)
  await page.getByRole('button', { name: 'Stop repeating' }).click()
  await expect(page.getByText('Standing orders')).toHaveCount(0)
})

test('a dearer bill is warned about while it is typed, and suppliers are compared', async ({ page }) => {
  const { branchId } = await signUp(page)
  const ingredientId = crypto.randomUUID()
  await api(page.request, stockApi.saveIngredient, { branchId, params: { id: ingredientId }, body: chicken })
  const suppliers: string[] = []
  for (const [name, priceFils] of [
    ['Emirates Poultry', 18_000],
    ['Dear Foods', 24_000],
  ] as const) {
    const id = crypto.randomUUID()
    suppliers.push(id)
    await api(page.request, purchasingApi.saveSupplier, { branchId, params: { id }, body: { name } })
    await api(page.request, purchasingApi.savePrice, {
      branchId,
      params: { id },
      body: { ingredientId, packName: 'Box 10 kg', packQty: 10_000_000, priceFils },
    })
  }
  await api(page.request, purchasingApi.postBill, {
    branchId,
    body: {
      supplierId: suppliers[0] ?? '',
      number: 'B-1',
      date: '2026-06-01',
      receiveNow: true,
      lines: [
        {
          account: 'stock',
          description: 'Chicken',
          ingredientId,
          qty: 10_000_000,
          netFils: 18_000,
          vatFils: 0,
        },
      ],
    },
  })

  await page.goto('/purchasing/prices')
  await expect(page.getByRole('row', { name: /Emirates Poultry.*Cheapest/ })).toBeVisible()
  await expect(page.getByRole('row', { name: /Dear Foods.*33% dearer/ })).toBeVisible()
  await expectGoodPage(page)
  // The buyer may put the dearer one first, and the choice is kept.
  await page.getByLabel('Chicken from Dear Foods').selectOption('preferred')
  await expect(page.getByLabel('Chicken from Dear Foods')).toHaveValue('preferred')
  await page.reload()
  await expect(page.getByLabel('Chicken from Dear Foods')).toHaveValue('preferred')

  await page.goto('/purchasing/bills')
  await page.getByRole('button', { name: 'Enter a bill' }).click()
  await page.getByLabel('Supplier').selectOption({ label: 'Emirates Poultry' })
  await page.getByLabel('Ingredient').selectOption(ingredientId)
  await page.getByLabel('Quantity billed', { exact: true }).fill('10')
  await page.getByLabel('Amount without VAT').fill('270')
  // Last paid AED 18 a kilogram, now 27. The bill may still be saved. The price reaches stock a moment after its bill.
  await expect(page.getByText(/50% dearer than the last three bills/)).toBeVisible()
  await expectGoodPage(page)
})

test('an owner sees what to order tonight, why, and makes the order', async ({ page }) => {
  const { branchId } = await signUp(page)
  const ingredientId = crypto.randomUUID()
  const supplierId = crypto.randomUUID()
  await api(page.request, stockApi.saveIngredient, { branchId, params: { id: ingredientId }, body: chicken })
  await api(page.request, stockApi.saveLevel, {
    branchId,
    params: { id: ingredientId },
    body: { reorderQty: 5_000_000 },
  })
  await api(page.request, purchasingApi.saveSupplier, {
    branchId,
    params: { id: supplierId },
    body: { name: 'Emirates Poultry', minOrderFils: 50_000 },
  })
  await api(page.request, purchasingApi.savePrice, {
    branchId,
    params: { id: supplierId },
    body: { ingredientId, packName: 'Box 10 kg', packQty: 10_000_000, priceFils: 18_000 },
  })

  await page.goto('/purchasing/tonight')
  await expect(page.getByRole('heading', { name: 'Emirates Poultry' })).toBeVisible()
  await expect(page.getByText(/No use recorded yet.*Keep at least 5\skg/)).toBeVisible()
  // One box covers it, but this supplier delivers nothing under AED 500 and nothing is known about use.
  await expect(page.getByText(/AED.320\.00 short of this supplier/)).toBeVisible()
  await expectGoodPage(page)
  await page.getByRole('button', { name: /Save order/ }).click()
  await expect(page.getByText('Nothing needs ordering tonight')).toBeVisible()
  await page.goto('/purchasing/orders')
  await expect(page.getByText(/Order 1/)).toBeVisible()
  // Cancelling an order is not done by one stray tap.
  await page.getByRole('button', { name: 'Cancel order' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Cancel order' })).toBeVisible()
  await page.getByRole('button', { name: 'Cancel order' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel order' }).click()
  await expect(page.getByRole('button', { name: 'Cancel order' })).toHaveCount(0)
})

test('something is asked for, ordered, and shown as ordered', async ({ page }) => {
  const { branchId } = await signUp(page)
  const ingredientId = crypto.randomUUID()
  const supplierId = crypto.randomUUID()
  await api(page.request, stockApi.saveIngredient, { branchId, params: { id: ingredientId }, body: chicken })
  await api(page.request, purchasingApi.saveSupplier, {
    branchId,
    params: { id: supplierId },
    body: { name: 'Emirates Poultry' },
  })
  await api(page.request, purchasingApi.savePrice, {
    branchId,
    params: { id: supplierId },
    body: { ingredientId, packName: 'Box 10 kg', packQty: 10_000_000, priceFils: 18_000 },
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/purchasing/requests')
  await page.getByLabel('Ingredient').selectOption(ingredientId)
  await page.getByLabel('How much', { exact: true }).fill('15')
  await page.getByRole('button', { name: 'Send request' }).click()
  await expect(page.getByText('Waiting', { exact: true })).toBeVisible()
  await expectGoodPage(page)
  await page.getByRole('button', { name: 'Make the orders' }).click()
  await expect(page.getByText('Ordered: 1')).toBeVisible()
})

test('goods left on consignment are billed once used, and a rebate shows what is owed', async ({ page }) => {
  test.setTimeout(90_000)
  const { branchId } = await signUp(page)
  const ingredientId = crypto.randomUUID()
  const supplierId = crypto.randomUUID()
  await api(page.request, stockApi.saveIngredient, { branchId, params: { id: ingredientId }, body: chicken })
  await api(page.request, purchasingApi.saveSupplier, {
    branchId,
    params: { id: supplierId },
    body: { name: 'Emirates Poultry' },
  })

  await page.goto('/purchasing/receive')
  await page.getByRole('button', { name: 'Delivery without an order' }).click()
  await page.getByLabel('Supplier').selectOption(supplierId)
  await page.getByLabel('Ingredient').selectOption(ingredientId)
  await page.getByLabel('Packs accepted').fill('10')
  await page.getByLabel('Price of one pack, without VAT').fill('18')
  await page.getByLabel('Temperature (°C)').fill('3')
  await page.getByLabel('On consignment: pay only for what is used').click()
  await page.getByRole('button', { name: 'Save delivery' }).click()
  await expect(page.getByText('On consignment', { exact: true })).toBeVisible()

  await api(page.request, stockApi.recordUsage, {
    branchId,
    body: { kind: 'waste', ingredientId, qty: 3_000_000, reason: 'spoiled' },
  })
  await page.goto('/purchasing/consignment')
  await expect(page.getByText(/Used, not billed: 3\skg/)).toBeVisible()
  await expectGoodPage(page)
  await page.getByRole('button', { name: 'Bill what was used' }).click()
  const panel = page.getByRole('dialog')
  await panel.getByLabel('Bill number').fill('C-1')
  await expect(panel.getByLabel('Amount without VAT')).toHaveValue('54.00')
  await panel.getByRole('button', { name: /Save bill/ }).click()
  await expect(page.getByText(/Used, not billed: 0\s(k?g)/)).toBeVisible()

  await page.goto('/purchasing/rebates')
  await page.getByRole('button', { name: 'Add agreement' }).click()
  await panel.getByLabel('Supplier').selectOption(supplierId)
  await panel.getByLabel('Share given back (%)').fill('10')
  await panel.getByLabel('From', { exact: true }).fill('2026-01-01')
  await panel.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('heading', { name: /Emirates Poultry · 10%/ })).toBeVisible()
  await expectGoodPage(page)
  await page.getByRole('button', { name: 'Record what came' }).click()
  await panel.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('button', { name: 'Record what came' })).toHaveCount(0)
})

test('a supplier answers from their own page, and nothing changes until it is accepted', async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000)
  const { branchId } = await signUp(page)
  const ingredientId = crypto.randomUUID()
  const supplierId = crypto.randomUUID()
  await api(page.request, stockApi.saveIngredient, { branchId, params: { id: ingredientId }, body: chicken })
  await api(page.request, purchasingApi.saveSupplier, {
    branchId,
    params: { id: supplierId },
    body: { name: 'Emirates Poultry' },
  })
  const line = { ingredientId, packName: 'Box 10 kg', packQty: 10_000_000, priceFils: 18_000 }
  await api(page.request, purchasingApi.savePrice, { branchId, params: { id: supplierId }, body: line })
  await api(page.request, purchasingApi.createOrder, {
    branchId,
    body: { supplierId, lines: [{ ...line, packs: 2_000 }] },
  })

  await page.goto('/purchasing/suppliers')
  await page.getByText('Emirates Poultry').click()
  const panel = page.getByRole('dialog')
  await panel.getByRole('tab', { name: 'Their page' }).click()
  await panel.getByRole('button', { name: 'Make a link' }).click()
  const url = await panel.getByLabel('Link for this supplier').inputValue()

  const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const supplier = await context.newPage()
  await supplier.goto(new URL(new URL(url).pathname, page.url()).href)
  await expect(supplier.getByRole('heading', { name: 'Order 1' })).toBeVisible()
  await expectGoodPage(supplier)
  await supplier.getByRole('button', { name: 'We have this order' }).click()
  await expect(supplier.getByText('The restaurant can see that you have it.')).toBeVisible()
  await supplier.getByRole('button', { name: 'Propose a change' }).click()
  await supplier.getByLabel('Chicken (Box 10 kg)').fill('1')
  await supplier.getByRole('button', { name: 'Send to the restaurant' }).click()
  await expect(supplier.getByText('Waiting', { exact: true })).toBeVisible()
  await supplier.getByRole('tab', { name: 'Send a file' }).click()
  await supplier.getByLabel('What are you sending?').selectOption('bill')
  await supplier.getByLabel('Your document number').fill('EP-9')
  await supplier.getByLabel('Photo or PDF').setInputFiles({
    name: 'bill.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4 bill'),
  })
  await supplier.getByRole('button', { name: 'Send file' }).click()
  await expect(supplier.getByText('Sent. Thank you.')).toBeVisible()
  await expectGoodPage(supplier)

  await page.goto('/purchasing/from-suppliers')
  await expect(page.getByText('Chicken, Box 10 kg: 2 becomes 1')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Open the file' })).toBeVisible()
  await expectGoodPage(page)
  await page
    .getByRole('listitem')
    .filter({ hasText: 'Change to an order' })
    .getByRole('button', { name: 'Accept' })
    .click()
  await expect(page.getByText('Accepted', { exact: true })).toBeVisible()
  await page.goto('/purchasing/orders')
  await page.getByText('Emirates Poultry').first().click()
  await expect(page.getByText('1 x Box 10 kg')).toBeVisible()

  await supplier.reload()
  await expect(supplier.getByText('1 x Box 10 kg')).toBeVisible()
  await context.close()
})

test('an owner sees who served badly and has the words to tell them', async ({ page }) => {
  const { branchId } = await signUp(page)
  const ingredientId = crypto.randomUUID()
  const supplierId = crypto.randomUUID()
  await api(page.request, stockApi.saveIngredient, { branchId, params: { id: ingredientId }, body: chicken })
  await api(page.request, purchasingApi.saveSupplier, {
    branchId,
    params: { id: supplierId },
    body: { name: 'Emirates Poultry' },
  })
  const line = { ingredientId, packName: 'Box 10 kg', packQty: 10_000_000, priceFils: 18_000 }
  await api(page.request, purchasingApi.createOrder, {
    branchId,
    body: { supplierId, expectedOn: '2020-01-01', lines: [{ ...line, packs: 2_000 }] },
  })
  await page.goto('/purchasing/watch')
  const card = page.getByRole('listitem', { name: 'Emirates Poultry' })
  await expect(card.getByText(/Score \d+/)).toBeVisible()
  await card.getByText('Message to the supplier').click()
  await expect(card.getByText(/We are still waiting for order 1\./)).toBeVisible()
  await expectGoodPage(page)
})

for (const lang of ['en', 'ar'] as const) {
  test(`purchasing pages are usable on a desk and a phone in ${lang}`, async ({ page }) => {
    test.setTimeout(120_000)
    if (lang === 'ar') await useArabic(page)
    const { branchId } = await signUp(page)
    const ingredientId = crypto.randomUUID()
    const supplierId = crypto.randomUUID()
    await api(page.request, stockApi.saveIngredient, {
      branchId,
      params: { id: ingredientId },
      body: chicken,
    })
    await api(page.request, stockApi.saveLevel, {
      branchId,
      params: { id: ingredientId },
      body: { reorderQty: 5_000_000 },
    })
    await api(page.request, purchasingApi.saveSupplier, {
      branchId,
      params: { id: supplierId },
      body: {
        name: 'Emirates Poultry',
        nameAr: 'دواجن الإمارات',
        trn: '100000000000003',
        phone: '+971500000000',
      },
    })
    const line = { ingredientId, packName: 'Box 10 kg', packQty: 10_000_000, priceFils: 18_000, packs: 1_000 }
    const order = await api(page.request, purchasingApi.createOrder, {
      branchId,
      body: { supplierId, lines: [line] },
    })
    await api(page.request, purchasingApi.receive, {
      branchId,
      body: { supplierId, lines: [{ ...line, packs: 500, temperatureTenthC: 30 }] },
    })
    await api(page.request, purchasingApi.postBill, {
      branchId,
      body: {
        supplierId,
        number: 'EP-1',
        date: '2026-06-01',
        lines: [{ account: 'rent', description: 'Rent', netFils: 100_000, vatFils: 5_000 }],
      },
    })
    const paths = [
      '/purchasing/orders',
      `/print/purchase-order/${order.id}`,
      '/purchasing/receive',
      '/purchasing/bills',
      '/purchasing/suppliers',
      '/purchasing/prices',
      '/purchasing/tonight',
      '/purchasing/requests',
      '/purchasing/consignment',
      '/purchasing/rebates',
      '/purchasing/from-suppliers',
      '/purchasing/watch',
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

test('a cook receives an ordered delivery on a phone and sees no price', async ({ page, browser }) => {
  const { branchId } = await signUp(page)
  const ingredientId = crypto.randomUUID()
  const supplierId = crypto.randomUUID()
  await api(page.request, stockApi.saveIngredient, { branchId, params: { id: ingredientId }, body: chicken })
  await api(page.request, purchasingApi.saveSupplier, {
    branchId,
    params: { id: supplierId },
    body: { name: 'Emirates Poultry' },
  })
  await api(page.request, purchasingApi.createOrder, {
    branchId,
    body: {
      supplierId,
      lines: [{ ingredientId, packName: 'Box 10 kg', packQty: 10_000_000, packs: 2_000, priceFils: 18_000 }],
    },
  })
  const email = `cook-${crypto.randomUUID().slice(-12)}@example.com`
  await api(page.request, identityApi.createUser, {
    body: {
      name: 'Cook',
      email,
      password: 'correct horse battery',
      roles: [{ branchId: null, builtinRole: 'kitchen', roleId: null }],
    },
  })

  const theirs = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  await api(theirs.request, identityApi.login, { body: { email, password: 'correct horse battery' } })
  await theirs.goto('/purchasing/receive')
  await theirs.getByRole('button', { name: /Order 1/ }).click()
  await theirs.getByLabel('Temperature (°C)').fill('3')
  await theirs.getByLabel('Expiry date').fill('2030-01-05')
  await expect(theirs.getByLabel('Price of one pack')).toHaveCount(0)
  await expectGoodPage(theirs)
  await theirs.getByRole('button', { name: 'Save delivery' }).click()
  await expect(theirs.getByText('Earlier deliveries')).toBeVisible()
  await expect(theirs.getByText(/360\.00|180\.00/)).toHaveCount(0)
  await useArabic(theirs)
  await expectGoodPage(theirs)
  const [kept] = await api(page.request, purchasingApi.receipts, { branchId })
  expect(kept?.valueFils).toBe(36_000)
  await theirs.context().close()
})

test('a delivery saved again after a lost answer is booked once, and a changed one says what is there', async ({
  page,
}) => {
  const { branchId } = await signUp(page)
  const [breast, supplierId] = [crypto.randomUUID(), crypto.randomUUID()]
  await api(page.request, stockApi.saveIngredient, { branchId, params: { id: breast }, body: chicken })
  await api(page.request, purchasingApi.saveSupplier, {
    branchId,
    params: { id: supplierId },
    body: { name: 'Emirates Poultry' },
  })
  await api(page.request, purchasingApi.createOrder, {
    branchId,
    body: {
      supplierId,
      lines: [
        { ingredientId: breast, packName: 'Box 10 kg', packQty: 10_000_000, priceFils: 18_000, packs: 2_000 },
      ],
    },
  })
  await page.goto('/purchasing/receive')
  await page.getByRole('button', { name: /Order 1/ }).click()
  await page.getByLabel('Packs accepted').fill('1')
  await page.getByLabel('Temperature (°C)').fill('3')
  await page.getByLabel('Expiry date').fill('2030-01-05')
  // The server saves it, the answer never arrives.
  await page.route('**/api/purchasing/receipts', async (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    await route.fetch()
    await route.abort()
  })
  const save = page.getByRole('button', { name: 'Save delivery' })
  await save.click()
  await expect(page.getByRole('alert')).toBeVisible()
  await page.unroute('**/api/purchasing/receipts')

  await page.getByLabel('Temperature (°C)').fill('4')
  await save.click()
  await expect(page.getByText('Delivery 1 was already saved')).toBeVisible()
  await expect(page.getByText('1 × Box 10 kg: Chicken')).toBeVisible()
  await expect(save).toBeDisabled()
  expect(await api(page.request, purchasingApi.receipts, { branchId })).toHaveLength(1)
})

test('a purchase order saved again after a lost answer is made once', async ({ page }) => {
  const { branchId } = await signUp(page)
  const [breast, supplierId] = [crypto.randomUUID(), crypto.randomUUID()]
  await api(page.request, stockApi.saveIngredient, { branchId, params: { id: breast }, body: chicken })
  await api(page.request, stockApi.saveLevel, {
    branchId,
    params: { id: breast },
    body: { reorderQty: 5_000_000 },
  })
  await api(page.request, purchasingApi.saveSupplier, {
    branchId,
    params: { id: supplierId },
    body: { name: 'Emirates Poultry' },
  })
  await api(page.request, purchasingApi.savePrice, {
    branchId,
    params: { id: supplierId },
    body: { ingredientId: breast, packName: 'Box 10 kg', packQty: 10_000_000, priceFils: 18_000 },
  })
  await page.goto('/purchasing/orders')
  await page.getByRole('button', { name: 'Prepare this order' }).click()
  const panel = page.getByRole('dialog')
  // The server makes the order, the answer never arrives.
  await page.route('**/api/purchasing/orders', async (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    await route.fetch()
    await route.abort()
  })
  await panel.getByRole('button', { name: /Save order/ }).click()
  await expect(panel.getByRole('alert')).toBeVisible()
  await page.unroute('**/api/purchasing/orders')

  await panel.getByLabel('Note').fill('Morning please')
  await panel.getByRole('button', { name: /Save order/ }).click()
  await expect(panel.getByText('Order 1 was already saved')).toBeVisible()
  await expect(panel.getByRole('button', { name: /Save order/ })).toBeDisabled()
  expect(await api(page.request, purchasingApi.orders, { branchId })).toHaveLength(1)
})

test('a delivery at another price than ordered shows both and asks once', async ({ page }) => {
  const { branchId } = await signUp(page)
  const [breast, supplierId] = [crypto.randomUUID(), crypto.randomUUID()]
  await api(page.request, stockApi.saveIngredient, { branchId, params: { id: breast }, body: chicken })
  await api(page.request, purchasingApi.saveSupplier, {
    branchId,
    params: { id: supplierId },
    body: { name: 'Emirates Poultry' },
  })
  await api(page.request, purchasingApi.createOrder, {
    branchId,
    body: {
      supplierId,
      lines: [
        { ingredientId: breast, packName: 'Box 10 kg', packQty: 10_000_000, priceFils: 9_250, packs: 1_000 },
      ],
    },
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/purchasing/receive')
  await page.getByRole('button', { name: /Order 1/ }).click()
  await page.getByLabel('Temperature (°C)').fill('3')
  await page.getByLabel('Expiry date').fill('2030-01-05')
  await page.getByLabel('Price of one pack, without VAT').fill('97.50')
  await expect(
    page.getByText(/Ordered AED\s92\.50 · received AED\s97\.50 · difference \+AED\s5\.00/),
  ).toBeVisible()
  await expectGoodPage(page)
  await page.getByRole('button', { name: 'Save delivery' }).click()
  const asked = page.getByRole('dialog')
  await expect(asked.getByText('The price is not the ordered one')).toBeVisible()
  expect(await api(page.request, purchasingApi.receipts, { branchId })).toHaveLength(0)
  await asked.getByRole('button', { name: 'Save at this price' }).click()
  await expect(page.getByText('No bill yet')).toBeVisible()
  expect(await api(page.request, purchasingApi.receipts, { branchId })).toHaveLength(1)
})

test('a delivery without a price is not saved at nothing', async ({ page }) => {
  const { branchId } = await signUp(page)
  const [breast, supplierId] = [crypto.randomUUID(), crypto.randomUUID()]
  await api(page.request, stockApi.saveIngredient, { branchId, params: { id: breast }, body: chicken })
  await api(page.request, purchasingApi.saveSupplier, {
    branchId,
    params: { id: supplierId },
    body: { name: 'Emirates Poultry' },
  })
  await page.goto('/purchasing/receive')
  await page.getByRole('button', { name: 'Delivery without an order' }).click()
  await page.getByLabel('Supplier').selectOption({ label: 'Emirates Poultry' })
  await page.getByLabel('Ingredient').selectOption({ label: 'Chicken' })
  await page.getByLabel('Packs accepted').fill('2')
  await page.getByLabel('Temperature (°C)').fill('3')
  await page.getByLabel('Expiry date').fill('2030-01-05')
  await page.getByRole('button', { name: 'Save delivery' }).click()
  await expect(page.getByRole('alert')).toContainText('Enter the price')
  expect(await api(page.request, purchasingApi.receipts, { branchId })).toHaveLength(0)
})

test('a lost order or delivery, then the page loaded anew, is asked about and not booked twice', async ({
  page,
}) => {
  const { branchId } = await signUp(page)
  const [breast, supplierId] = [crypto.randomUUID(), crypto.randomUUID()]
  await api(page.request, stockApi.saveIngredient, { branchId, params: { id: breast }, body: chicken })
  await api(page.request, stockApi.saveLevel, {
    branchId,
    params: { id: breast },
    body: { reorderQty: 50_000_000 },
  })
  await api(page.request, purchasingApi.saveSupplier, {
    branchId,
    params: { id: supplierId },
    body: { name: 'Emirates Poultry' },
  })
  await api(page.request, purchasingApi.savePrice, {
    branchId,
    params: { id: supplierId },
    body: { ingredientId: breast, packName: 'Box 10 kg', packQty: 10_000_000, priceFils: 18_000 },
  })
  const loseAnswers = (path: string) =>
    page.route(path, async (route) => {
      if (route.request().method() !== 'POST') return route.continue()
      await route.fetch()
      await route.abort()
    })
  const asked = page.getByText(/This was saved at .+ by .+: is this another one\?/)

  const order = async () => {
    await page.goto('/purchasing/orders')
    // Typed by hand: once an order exists, nothing is suggested any more.
    await page.getByRole('button', { name: 'New order' }).first().click()
    const panel = page.getByRole('dialog')
    await panel.getByLabel('Supplier').selectOption({ label: 'Emirates Poultry' })
    await panel.getByRole('button', { name: 'Add a line' }).click()
    await panel.getByLabel('Ingredient').selectOption({ label: 'Chicken' })
    await panel.getByLabel('Price of one pack, without VAT').fill('18')
    await panel.getByRole('button', { name: /Save order/ }).click()
  }
  await loseAnswers('**/api/purchasing/orders')
  await order()
  await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible()
  await page.unroute('**/api/purchasing/orders')
  await order()
  await expect(asked).toBeVisible()
  await page.getByRole('button', { name: 'No, it is the same one' }).click()
  expect(await api(page.request, purchasingApi.orders, { branchId })).toHaveLength(1)

  const deliver = async () => {
    await page.goto('/purchasing/receive')
    await page.getByRole('button', { name: 'Delivery without an order' }).click()
    await page.getByLabel('Supplier').selectOption({ label: 'Emirates Poultry' })
    await page.getByLabel('Ingredient').selectOption({ label: 'Chicken' })
    await page.getByLabel('Packs accepted').fill('1')
    await page.getByLabel('Price of one pack, without VAT').fill('18')
    await page.getByLabel('Temperature (°C)').fill('3')
    await page.getByLabel('Expiry date').fill('2030-01-05')
    await page.getByRole('button', { name: 'Save delivery' }).click()
  }
  await loseAnswers('**/api/purchasing/receipts')
  await deliver()
  await expect(page.getByRole('alert')).toBeVisible()
  await page.unroute('**/api/purchasing/receipts')
  await deliver()
  await expect(asked).toBeVisible()
  await expectGoodPage(page)
  expect(await api(page.request, purchasingApi.receipts, { branchId })).toHaveLength(1)
  await page.getByRole('button', { name: 'Yes, save another one' }).click()
  await expect(page.getByText('No bill yet').first()).toBeVisible()
  expect(await api(page.request, purchasingApi.receipts, { branchId })).toHaveLength(2)
})

test('a delivery typed by hand has the supplier’s price filled in, and says afterwards what was refused', async ({
  page,
}) => {
  const { branchId } = await signUp(page)
  const [breast, supplierId] = [crypto.randomUUID(), crypto.randomUUID()]
  await api(page.request, stockApi.saveIngredient, { branchId, params: { id: breast }, body: chicken })
  await api(page.request, purchasingApi.saveSupplier, {
    branchId,
    params: { id: supplierId },
    body: { name: 'Emirates Poultry' },
  })
  await api(page.request, purchasingApi.savePrice, {
    branchId,
    params: { id: supplierId },
    body: { ingredientId: breast, packName: 'Box 10 kg', packQty: 10_000_000, priceFils: 18_000 },
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/purchasing/receive')
  await page.getByRole('button', { name: 'Delivery without an order' }).click()
  await page.getByLabel('Supplier').selectOption({ label: 'Emirates Poultry' })
  await page.getByLabel('Ingredient').selectOption({ label: 'Chicken' })
  await expect(page.getByLabel('Price of one pack, without VAT')).toHaveValue('180.00')
  await expect(page.getByLabel('Pack', { exact: true })).toHaveValue('Box 10 kg')
  await page.getByLabel('Packs accepted').fill('2')
  await page.getByLabel('Packs refused').fill('1')
  await page.getByLabel('Why refused').fill('Crushed box')
  await page.getByLabel('Temperature (°C)').fill('3')
  await page.getByLabel('Expiry date').fill('2030-01-05')
  await page.getByRole('button', { name: 'Save delivery' }).click()
  await page.getByRole('button', { name: /Delivery 1/ }).click()
  await expect(page.getByText('2 × Box 10 kg: Chicken')).toBeVisible()
  await expect(page.getByText('1 refused: Crushed box')).toBeVisible()
  await expectGoodPage(page)

  await page.goto('/purchasing/orders')
  await page.getByRole('button', { name: 'New order' }).first().click()
  const panel = page.getByRole('dialog')
  await panel.getByLabel('Supplier').selectOption({ label: 'Emirates Poultry' })
  await panel.getByRole('button', { name: 'Add a line' }).click()
  await panel.getByLabel('Ingredient').selectOption({ label: 'Chicken' })
  await expect(panel.getByLabel('Price of one pack, without VAT')).toHaveValue('180.00')
})
