import { catalogApi, identityApi, orderingApi, stockApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import type { Page } from '@playwright/test'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

async function kitchen(page: Page) {
  const company = await signUp(page)
  const { menu, tables } = await stockVenue(company)
  const beans = newId()
  await api(page.request, stockApi.saveIngredient, {
    params: { id: beans },
    body: { name: 'Coffee beans', nameAr: 'حبوب القهوة', baseUnit: 'g', category: 'dry' },
  })
  await api(page.request, stockApi.saveRecipe, {
    params: { kind: 'item', id: menu.items.latte },
    body: {
      outputQty: 1_000,
      method: 'Pull a double shot\nSteam the milk',
      lines: [{ ingredientId: beans, qty: 18_000 }],
    },
  })
  const branchId = company.branchId
  const order = await api(page.request, orderingApi.openOrder, {
    body: { channel: 'waiter', tableIds: [tables.T1] },
    branchId,
  })
  await api(page.request, orderingApi.addLines, {
    params: { id: order.id },
    body: { send: true, holdCourses: [], lines: [{ menuItemId: menu.items.latte, qty: 2_000 }] },
    branchId,
  })
  return { branchId }
}

test('the owner switches recipe cards on and a cook opens one with one tap', async ({ page }) => {
  await kitchen(page)
  await page.goto('/pos/kitchen')
  await expect(page.getByRole('heading', { name: 'T1' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Recipe of Latte' })).toHaveCount(0)

  await page.goto('/settings/order-rules')
  await page.getByRole('switch', { name: 'Show recipe cards on the kitchen screen' }).click()
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Saved', { exact: true }).first()).toBeVisible()

  await page.goto('/pos/kitchen')
  const open = page.getByRole('button', { name: 'Recipe of Latte' })
  const box = await open.boundingBox()
  expect(Math.min(box?.width ?? 0, box?.height ?? 0)).toBeGreaterThanOrEqual(56)
  await open.click()
  const card = page.getByRole('dialog', { name: 'Latte' })
  await expect(card.getByText('Coffee beans')).toBeVisible()
  await expect(card.getByText('18 g')).toBeVisible()
  await expect(card.getByText('Steam the milk')).toBeVisible()
  await expectGoodPage(page)
})

test('the recipe card reads in Arabic', async ({ page }) => {
  const { branchId } = await kitchen(page)
  const now = await api(page.request, orderingApi.settings, { branchId })
  await api(page.request, orderingApi.saveSettings, { body: { ...now, recipeCards: true }, branchId })
  await useArabic(page)
  await page.goto('/pos/kitchen')
  await page.getByRole('button', { name: /^وصفة/ }).click()
  await expect(page.getByRole('dialog').getByText('حبوب القهوة')).toBeVisible()
  await expectGoodPage(page)
})

test('the chef shows the right plate and a cook reads the steps in Hindi', async ({ page }) => {
  const { branchId } = await kitchen(page)
  const now = await api(page.request, orderingApi.settings, { branchId })
  await api(page.request, orderingApi.saveSettings, { body: { ...now, recipeCards: true }, branchId })

  await page.goto('/pos/recipes')
  await page.getByRole('button', { name: 'Latte' }).click()
  await page.getByLabel('Add a photo').setInputFiles('e2e/support/practice-picture.jpg')
  await expect(page.getByRole('img', { name: 'Photo 1 of Latte' })).toBeVisible()
  await page.getByLabel('Steps in हिन्दी').fill('डबल शॉट निकालें\nदूध गरम करें')
  await page.getByRole('button', { name: 'Keep these steps' }).click()
  await expect(page.getByRole('region', { name: 'Steps in your cooks’ languages' })).toContainText('हिन्दी')
  await expectGoodPage(page)

  const { user } = await api(page.request, identityApi.me)
  await page.addInitScript((id) => localStorage.setItem(`mf.staffLang.${id}`, 'hi'), user.id)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/pos/kitchen')
  await page.getByRole('button', { name: /Latte/ }).last().click()
  const card = page.getByRole('dialog')
  await expect(card.getByText('दूध गरम करें')).toBeVisible()
  await expect(card.getByRole('img', { name: 'तैयार प्लेट की फ़ोटो 1' })).toBeVisible()
  await expectGoodPage(page)
  await card.screenshot({ path: process.env.MF_SHOT ?? 'test-results/plate.png' })
})

for (const lang of ['en', 'ar'] as const) {
  test(`the cook is told when to start each dish of a ticket (${lang})`, async ({ page }) => {
    const company = await signUp(page)
    const { menu, tables } = await stockVenue(company)
    const branchId = company.branchId
    for (const [id, prepMinutes] of [
      [menu.items.steak, 18],
      [menu.items.margherita, 12],
    ] as const) {
      const { id: _, ...item } = await api(page.request, catalogApi.getItem, { params: { id } })
      await api(page.request, catalogApi.updateItem, {
        params: { id },
        body: { ...item, prepMinutes } as never,
      })
    }
    const now = await api(page.request, orderingApi.settings, { branchId })
    await api(page.request, orderingApi.saveSettings, { body: { ...now, cookTogether: true }, branchId })
    const order = await api(page.request, orderingApi.openOrder, {
      body: { channel: 'waiter', tableIds: [tables.T1] },
      branchId,
    })
    await api(page.request, orderingApi.addLines, {
      params: { id: order.id },
      body: {
        send: true,
        holdCourses: [],
        lines: [
          { menuItemId: menu.items.steak, qty: 250_000 },
          { menuItemId: menu.items.margherita, qty: 1_000 },
        ],
      },
      branchId,
    })
    if (lang === 'ar') await useArabic(page)
    await page.goto('/pos/kitchen')
    const ar = lang === 'ar'
    await expect(page.getByText(ar ? 'ابدأ به أولًا' : 'Start first')).toBeVisible()
    await expect(
      page.getByText(ar ? 'يبدأ بعد الأول بـ 6 دقائق' : 'Start 6 minutes after the first'),
    ).toBeVisible()
    await page.getByRole('button', { name: ar ? 'بدء' : 'Start', exact: true }).click()
    await expect(page.getByText(ar ? 'ابدأ الآن' : 'Start now')).toBeVisible()
    await expect(page.getByText(ar ? 'ابدأ بعد 6 دقائق' : 'Start in 6 minutes')).toBeVisible()
    await expectGoodPage(page)
    await page.screenshot({ path: `.data/shots/cook-${lang}.png` })
  })
}

for (const lang of ['en', 'ar'] as const) {
  test(`a takeaway bag is ticked and labelled before it is handed over (${lang})`, async ({ page }) => {
    const company = await signUp(page)
    const { menu } = await stockVenue(company)
    const branchId = company.branchId
    const now = await api(page.request, orderingApi.settings, { branchId })
    await api(page.request, orderingApi.saveSettings, { body: { ...now, packCheck: true }, branchId })
    const order = await api(page.request, orderingApi.openOrder, {
      body: { channel: 'takeaway', customerName: 'Noor' },
      branchId,
    })
    await api(page.request, orderingApi.updateOrder, {
      params: { id: order.id },
      body: { allergies: ['peanuts'] },
      branchId,
    })
    await api(page.request, orderingApi.addLines, {
      params: { id: order.id },
      body: { send: true, holdCourses: [], lines: [{ menuItemId: menu.items.latte, qty: 2_000 }] },
      branchId,
    })
    const board = await api(page.request, orderingApi.kitchen, { branchId })
    const id = board.tickets[0]?.id ?? ''
    for (const from of ['new', 'new', 'preparing'] as const) {
      await api(page.request, orderingApi.bumpTicket, {
        params: { id },
        body: { from, sawAllergies: ['peanuts'] },
        branchId,
      })
    }
    const ar = lang === 'ar'
    if (ar) await useArabic(page)
    await page.goto('/pos/kitchen')
    await page.getByRole('button', { name: ar ? /مراجعة الكيس/ : /Check the bag/ }).click()
    const bag = page.getByRole('dialog')
    await expect(bag.getByRole('alert')).toContainText(ar ? 'الفول السوداني' : /peanuts/i)
    const close = bag.getByRole('button', {
      name: ar ? 'إغلاق الكيس وطباعة الملصقات' : 'Close the bag and print labels',
    })
    await expect(close).toBeDisabled()
    const boxes = bag.getByRole('checkbox')
    await expect(boxes).toHaveCount(4)
    for (let i = 0; i < 4; i++) {
      await boxes.nth(i).click()
      await expect(boxes.nth(i)).toBeChecked()
    }
    await bag.getByRole('button', { name: ar ? 'كيس إضافي' : 'One bag more' }).click()
    await expectGoodPage(page)
    await page.screenshot({ path: `.data/shots/pack-${lang}.png` })
    await close.click()
    await bag
      .getByRole('link', { name: ar ? 'طباعة الملصقات من هذه الشاشة' : 'Print labels from this screen' })
      .click()
    await expect(page.getByText('Bag 2 of 2')).toBeVisible()
    await expect(page.getByText('كيس 1 من 2')).toBeVisible()
    await expectGoodPage(page)
    await page.screenshot({ path: `.data/shots/label-${lang}.png` })

    await page.goto('/pos/kitchen')
    await page.getByRole('button', { name: /Latte|لاتيه/ }).click()
    await expect(page.getByRole('button', { name: /Latte|لاتيه/ })).toHaveCount(0)
  })
}

test('the kitchen ticket and the bill a guest sees carry both languages', async ({ page }) => {
  await kitchen(page)
  await page.goto('/pos/kitchen')
  const ticket = page.getByRole('article', { name: /T1/ })
  await expect(ticket.getByText('Latte', { exact: true })).toBeVisible()
  await expect(ticket.getByText('لاتيه')).toBeVisible()

  const branch = (await api(page.request, identityApi.me)).branches[0]?.id ?? ''
  const { orders } = await api(page.request, orderingApi.board, { branchId: branch })
  const order = await api(page.request, orderingApi.order, {
    params: { id: orders[0]?.id ?? '' },
    branchId: branch,
  })
  const checkId = order.checks[0]?.id ?? ''
  await api(page.request, orderingApi.printBill, { params: { id: checkId }, branchId: branch })
  await page.goto(`/print/bill/${checkId}`)
  await expect(page.getByText(/حساب مبدئي/)).toBeVisible()
  await expect(page.getByRole('listitem').filter({ hasText: 'Latte' })).toContainText('لاتيه')
})
