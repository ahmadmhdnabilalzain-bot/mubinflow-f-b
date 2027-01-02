import { catalogApi, identityApi } from '@mubinflow/contracts'
import type { Page } from '@playwright/test'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'

/** A dish on a live menu, and its price as it is now. */
async function oneDish(page: Page) {
  const me = await api(page.request, identityApi.me)
  const brandId = me.brands[0]?.id ?? ''
  const menu = await api(page.request, catalogApi.createMenu, {
    body: { brandId, name: 'Main menu', nameAr: 'القائمة', channels: [], branchIds: null, schedule: null },
  })
  const section = await api(page.request, catalogApi.createSection, {
    params: { id: menu.id },
    body: { name: 'Drinks', nameAr: 'المشروبات' },
  })
  const { id } = await api(page.request, catalogApi.createItem, {
    body: {
      brandId,
      name: 'Karak tea',
      nameAr: 'كرك',
      priceFils: 500,
      type: 'drink',
      soldBy: 'portion',
      vatCategory: 'S',
      prepArea: 'bar',
      picture: null,
      allergens: [],
      allergensConfirmed: true,
      diets: [],
      tags: [],
      containsAlcohol: false,
      containsPork: false,
      minAge: null,
      calories: null,
      prepMinutes: null,
      barcode: null,
      sku: null,
      notInBranches: [],
      groupIds: [],
      comboSteps: [],
      sectionId: section.id,
    },
  })
  await api(page.request, catalogApi.publishMenu, { params: { id: menu.id } })
  return async () => (await api(page.request, catalogApi.getItem, { params: { id } })).priceFils
}

test('an owner changes a price from the phone, plans another and puts the first one back', async ({
  page,
}) => {
  await signUp(page)
  const priceNow = await oneDish(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/menu/items')

  await page.getByRole('button', { name: /Change the price of Karak tea/ }).click()
  const box = page.getByRole('dialog', { name: 'Price of Karak tea' })
  await box.getByLabel('New price (AED)').fill('6')
  await expectGoodPage(page)
  await box.getByRole('button', { name: 'Change the price' }).click()
  await expect(box).toHaveCount(0)
  await expect.poll(priceNow).toBe(600)

  await page.getByRole('button', { name: /Change the price of Karak tea/ }).click()
  await box.getByLabel('New price (AED)').fill('7')
  await box.getByLabel('On this day').fill('2099-01-02')
  await box.getByLabel('At', { exact: true }).fill('18:00')
  await box.getByRole('button', { name: 'Plan the price' }).click()
  await expect(page.getByText('18:00')).toBeVisible()
  expect(await priceNow()).toBe(600)

  await page.goto('/menu/prices')
  await page.getByRole('tab', { name: 'History' }).click()
  await page.getByRole('button', { name: /Put Karak tea back to/ }).click()
  await expect.poll(priceNow).toBe(500)
})

test('the price box reads right in Arabic', async ({ page }) => {
  await signUp(page)
  await oneDish(page)
  await useArabic(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/menu/items')
  await page.getByRole('button', { name: /تغيير سعر كرك/ }).click()
  await expect(page.getByRole('dialog', { name: 'سعر كرك' })).toBeVisible()
  await expectGoodPage(page)
})

for (const lang of ['en', 'ar'] as const) {
  test(`the history says where an offer holds, and the offer form how a percentage counts (${lang})`, async ({
    page,
  }) => {
    await signUp(page)
    await oneDish(page)
    const items = await api(page.request, catalogApi.listItems)
    await api(page.request, catalogApi.savePriceRule, {
      params: { id: crypto.randomUUID() },
      body: {
        name: 'Happy hour',
        itemIds: items.map((i) => i.id),
        sectionIds: [],
        itemTypes: [],
        branchIds: null,
        channels: ['counter'],
        schedule: { days: [], from: '17:00', to: '19:00' },
        kind: 'percent_off',
        value: 5_000,
        priority: 10,
      },
    })
    if (lang === 'ar') await useArabic(page)
    const words =
      lang === 'en'
        ? {
            history: 'History',
            where: 'Happy hour · All branches · Counter · at set times',
            add: 'New offer or price',
            rule: /otherwise pay in that branch and channel/,
          }
        : {
            history: 'سجل الأسعار',
            where: /Happy hour · كل الفروع · .* · في أوقات محددة/,
            add: 'عرض أو سعر جديد',
            rule: /في ذلك الفرع وتلك القناة/,
          }
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/menu/prices')
    await page.getByRole('button', { name: words.add }).click()
    await expect(page.getByRole('dialog').getByText(words.rule)).toBeVisible()
    await page.keyboard.press('Escape')
    await page.getByRole('tab', { name: words.history }).click()
    await expect(page.getByText(words.where).filter({ visible: true }).first()).toBeVisible()
    await expectGoodPage(page)
    await page.screenshot({ path: `.data/shots/price-history-${lang}.png`, fullPage: true })
  })
}

for (const lang of ['en', 'ar'] as const) {
  test(`a second planned price for the same day takes the place of the first and says so (${lang})`, async ({
    page,
  }) => {
    await signUp(page)
    await oneDish(page)
    if (lang === 'ar') await useArabic(page)
    const words =
      lang === 'en'
        ? {
            open: /Change the price of Karak tea/,
            price: 'New price (AED)',
            day: 'On this day',
            plan: 'Plan the price',
            says: /Karak tea: replaces AED\s6\.00 planned by/,
          }
        : {
            open: /تغيير سعر كرك/,
            price: 'السعر الجديد (درهم)',
            day: 'في هذا اليوم',
            plan: 'جدولة السعر',
            says: /كرك: يحل محل السعر[^0-9]*6\.00/,
          }
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/menu/items')
    for (const price of ['6', '6.5']) {
      await page.getByRole('button', { name: words.open }).click()
      const box = page.getByRole('dialog')
      await box.getByLabel(words.price).fill(price)
      await box.getByLabel(words.day).fill('2099-01-02')
      await box.getByRole('button', { name: words.plan }).click()
      await expect(box).toHaveCount(0)
    }
    await expect(page.getByText(words.says).first()).toBeVisible()
    await page.screenshot({ path: `.data/shots/replaced-${lang}.png` })
    await expectGoodPage(page)
  })
}
