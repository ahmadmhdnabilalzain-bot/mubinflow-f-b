import { purchasingApi, stockApi } from '@mubinflow/contracts'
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
  const { branchId } = await signUp(page)
  const ingredientId = crypto.randomUUID()
  const supplierId = crypto.randomUUID()
  await api(page.request, stockApi.saveIngredient, { branchId, params: { id: ingredientId }, body: chicken })
  await api(page.request, purchasingApi.saveSupplier, {
    branchId,
    params: { id: supplierId },
    body: { name: 'Emirates Poultry', email: 'orders@poultry.example.com', phone: '0501234567' },
  })
  const order = await api(page.request, purchasingApi.createOrder, {
    branchId,
    body: {
      supplierId,
      lines: [{ ingredientId, packName: 'Box 10 kg', packQty: 10_000_000, priceFils: 18_000, packs: 2_000 }],
    },
  })

  await page.goto('/purchasing/orders')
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
  await supplier.goto(new URL(sentOrderLink(order.id), page.url()).href)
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
  await expect(page.getByText('Read from a photo or PDF')).toHaveCount(0)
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
