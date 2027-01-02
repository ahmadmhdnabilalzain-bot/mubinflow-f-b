import { catalogApi, orderingApi, stockApi } from '@mubinflow/contracts'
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
    await page.getByRole('button', { name: ar ? 'ابدأ' : 'Start', exact: true }).click()
    await expect(page.getByText(ar ? 'ابدأ الآن' : 'Start now')).toBeVisible()
    await expect(page.getByText(ar ? 'ابدأ بعد 6 دقائق' : 'Start in 6 minutes')).toBeVisible()
    await expectGoodPage(page)
    await page.screenshot({ path: `.data/shots/cook-${lang}.png` })
  })
}
