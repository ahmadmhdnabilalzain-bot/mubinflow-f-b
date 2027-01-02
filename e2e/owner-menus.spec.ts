import { catalogApi, guestOrderingApi, identityApi, taxApi } from '@mubinflow/contracts'
import type { Page } from '@playwright/test'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { type Group, OWNER_MENUS, type OwnerMenu } from './support/owner-menus.ts'

const september = () => `${new Date().getUTCFullYear() + 1}-09-01`

/** A picture that is the venue's own: one taken of a page. */
async function upload(page: Page): Promise<string> {
  const response = await page.request.post('/api/files?public=true', {
    multipart: { file: { name: 'table.png', mimeType: 'image/png', buffer: await page.screenshot() } },
  })
  expect(response.ok()).toBe(true)
  return ((await response.json()) as { id: string }).id
}

async function saveGroup(page: Page, group: Group, known: Map<string, string>): Promise<string> {
  const key = JSON.stringify(group)
  const found = known.get(key)
  if (found) return found
  const id = crypto.randomUUID()
  await api(page.request, catalogApi.saveGroup, {
    params: { id },
    body: {
      kind: group.kind,
      name: group.name,
      nameAr: group.nameAr,
      min: group.kind === 'extra' ? 0 : 1,
      max: 1,
      onMenu: group.onMenu ?? false,
      options: group.options.map((o, i) => ({
        id: crypto.randomUUID(),
        name: o.name,
        nameAr: o.nameAr,
        priceFils: o.plus,
        isDefault: group.kind !== 'extra' && i === 0,
        maxQty: 1,
        addsAllergens: [],
        removesAllergens: [],
        removesTag: null,
        calories: null,
      })),
    },
  })
  known.set(key, id)
  return id
}

/** Builds the menu as an owner's screens would, through the same addresses. */
async function build(page: Page, spec: OwnerMenu, branchId: string): Promise<string> {
  const brandId = (await api(page.request, identityApi.me)).brands[0]?.id ?? ''
  const groups = new Map<string, string>()
  if (spec.style) {
    await api(page.request, catalogApi.saveMenuStyle, {
      body: { price: 'decimals', signs: [], noteEn: '', noteAr: '', ...spec.style },
      branchId,
    })
  }
  const { id: menuId } = await api(page.request, catalogApi.createMenu, {
    body: { brandId, name: 'Menu', nameAr: 'القائمة', channels: [], branchIds: null, schedule: null },
  })
  for (const section of spec.sections) {
    const addGroupId = section.adds ? await saveGroup(page, section.adds, groups) : null
    const style = {
      name: section.name,
      nameAr: section.nameAr,
      layout: section.layout ?? 'list',
      note: section.note ?? null,
      noteAr: section.noteAr ?? null,
      addGroupId,
      pictureFileId: section.picture ? await upload(page) : null,
    }
    const { id: sectionId } = await api(page.request, catalogApi.createSection, {
      params: { id: menuId },
      body: style,
    })
    for (const dish of section.dishes) {
      const groupIds = []
      for (const group of dish.groups ?? []) groupIds.push(await saveGroup(page, group, groups))
      if (section.adds && addGroupId) groupIds.push(addGroupId)
      const facts = { ...dish.facts }
      if (facts.availableFrom === 'SEPTEMBER') facts.availableFrom = september()
      const { id } = await api(page.request, catalogApi.createItem, {
        body: {
          brandId,
          sectionId,
          name: dish.name,
          nameAr: dish.nameAr,
          description: null,
          descriptionAr: null,
          type: 'food',
          soldBy: 'portion',
          priceFils: dish.price,
          vatCategory: 'S',
          prepArea: 'kitchen',
          picture: dish.photo ? { fileId: await upload(page), origin: 'own' } : null,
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
          groupIds,
          comboSteps: [],
          ...facts,
        },
      })
      if (section.featured === dish.name) {
        await api(page.request, catalogApi.updateSection, {
          params: { id: sectionId },
          body: { ...style, featuredItemId: id },
        })
      }
    }
  }
  await api(page.request, catalogApi.publishMenu, { params: { id: menuId } })
  return menuId
}

for (const spec of OWNER_MENUS) {
  test(`owner's menu: ${spec.key}`, async ({ page, browser }) => {
    const company = await signUp(page)
    await api(page.request, guestOrderingApi.saveShop, {
      body: { enabled: true },
      branchId: company.branchId,
    })
    await api(page.request, taxApi.saveFeeSettings, {
      branchId: company.branchId,
      body: {
        validFrom: new Date().toISOString().slice(0, 10),
        serviceChargeBp: 0,
        serviceChargeChannels: [],
        municipalityFeeBp: 700,
        feeOnServiceCharge: false,
        vatOnFee: false,
        priceBasis: 'all_inclusive',
        acceptServiceChargeWarning: false,
      },
    })
    const menuId = await build(page, spec, company.branchId)
    const names = (lang: 'en' | 'ar') =>
      spec.sections.flatMap((s) => [s, ...s.dishes].map((x) => (lang === 'en' ? x.name : x.nameAr)))

    for (const lang of ['en', 'ar'] as const) {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
      const guest = await context.newPage()
      if (lang === 'ar') await useArabic(guest)
      await guest.goto(`/order/${company.branchId}`)
      const shown = guest.getByRole('main')
      for (const words of [...names(lang), ...spec.says[lang]]) {
        await expect.soft(shown, `phone (${lang}) says ${words}`).toContainText(words)
      }
      // Each sentence about money is said once, and no second one beside it says the same.
      const said = (await shown.textContent()) ?? ''
      expect(said.split(lang === 'en' ? 'municipality fee' : 'رسوم البلدية').length - 1).toBe(1)
      expect(said.split(lang === 'en' ? 'All prices are in AED' : 'جميع الأسعار').length - 1).toBe(1)
      await expectGoodPage(guest)
      await context.close()
    }

    // Paper carries both languages at once.
    await page.goto(`/print/menu/${menuId}`)
    const sheet = page.getByRole('main')
    for (const words of [...names('en'), ...names('ar'), ...spec.says.en, ...spec.says.ar]) {
      // Said on the phone only: paper is in both languages without being asked.
      if (words === '(N)' || words === '(S)') continue
      await expect.soft(sheet, `paper says ${words}`).toContainText(words)
    }
    const printed = (await sheet.textContent()) ?? ''
    expect(printed.split('municipality fee').length - 1).toBe(1)
    expect(printed.split('All prices are in AED').length - 1).toBe(1)
    await expectGoodPage(page)
  })
}

for (const lang of ['en', 'ar'] as const) {
  test(`a section is saved as a square and a tall picture (${lang})`, async ({ page }) => {
    const company = await signUp(page)
    const spec = OWNER_MENUS.find((m) => m.sections.some((s) => s.picture)) as OwnerMenu
    const menuId = await build(page, spec, company.branchId)
    if (lang === 'ar') await useArabic(page)
    await page.goto(`/menu/menus/${menuId}`)
    const words =
      lang === 'en'
        ? { open: 'Pictures', shape: 'Shape', save: 'Save this picture' }
        : { open: 'صور', shape: 'الشكل', save: 'احفظ هذه الصورة' }
    const [sheet] = await Promise.all([
      page.context().waitForEvent('page'),
      page.getByRole('link', { name: words.open, exact: true }).click(),
    ])
    for (const [shape, height] of [
      ['square', 1080],
      ['tall', 1920],
    ] as const) {
      await sheet.getByLabel(words.shape).selectOption(shape)
      const picture = sheet.locator('canvas[data-ready="true"]').first()
      await expect(picture).toHaveAttribute('height', String(height))
      // Drawn on, not a blank sheet: many colours come from the letters and the venue's own photo.
      const inked = await picture.evaluate((c: HTMLCanvasElement) => {
        const data = c.getContext('2d')?.getImageData(0, 0, c.width, c.height).data ?? []
        let dark = 0
        for (let i = 0; i < data.length; i += 4) if ((data[i] ?? 255) < 80) dark++
        return dark
      })
      expect(inked).toBeGreaterThan(1_000)
      const [file] = await Promise.all([
        sheet.waitForEvent('download'),
        sheet.getByRole('button', { name: words.save }).first().click(),
      ])
      expect(file.suggestedFilename()).toBe(`Breakfast table-${shape}.png`)
    }
    await expectGoodPage(sheet)
  })

  test(`before publishing, one Arabic name on two dishes is pointed out and nothing is blocked (${lang})`, async ({
    page,
  }) => {
    const company = await signUp(page)
    const menuId = await build(
      page,
      {
        key: 'hints',
        sections: [
          {
            name: 'Salads',
            nameAr: 'السلطات',
            dishes: [
              { name: 'Fattoush', nameAr: 'فتوش', price: 2_500 },
              { name: 'Garden choises', nameAr: 'فتوش', price: 2_700 },
            ],
          },
        ],
        says: { en: [], ar: [] },
      },
      company.branchId,
    )
    if (lang === 'ar') await useArabic(page)
    await page.goto(`/menu/menus/${menuId}`)
    const list = page.getByTestId('check-list')
    await expect(list).toContainText(lang === 'en' ? 'Same Arabic name' : 'الاسم العربي نفسه')
    await expect(list).toContainText('choises → choices')
    await expectGoodPage(page)
    // A hint, never a block: the menu was published with it.
    const menu = await api(page.request, catalogApi.getMenu, { params: { id: menuId } })
    expect(menu.status).toBe('live')
  })
}

test('a heading inside a section and a third language show on the phone and on paper, and the till says from when', async ({
  page,
  browser,
}) => {
  const company = await signUp(page)
  await api(page.request, guestOrderingApi.saveShop, { body: { enabled: true }, branchId: company.branchId })
  await api(page.request, catalogApi.saveTranslationSettings, { body: { languages: ['ru'] } })
  const menuId = await build(
    page,
    {
      key: 'headings',
      sections: [
        {
          name: 'Starters',
          nameAr: 'المقبلات',
          dishes: [
            { name: 'Lentil soup', nameAr: 'شوربة العدس', price: 1_800 },
            { name: 'Cold vine leaves', nameAr: 'ورق عنب بارد', price: 2_200 },
            {
              name: 'Night grill',
              nameAr: 'مشاوي الليل',
              price: 6_000,
              facts: { availableFrom: 'SEPTEMBER' },
            },
          ],
        },
      ],
      says: { en: [], ar: [] },
    },
    company.branchId,
  )
  const menu = await api(page.request, catalogApi.getMenu, { params: { id: menuId } })
  const soup = menu.sections[0]?.items.find((i) => i.name === 'Lentil soup')?.id ?? ''
  await api(page.request, catalogApi.saveTranslations, {
    body: { lang: 'ru', origin: 'typed', rows: [{ kind: 'item', id: soup, name: 'Чечевичный суп' }] },
  })
  await api(page.request, catalogApi.approveTranslations, {
    body: { lang: 'ru', rows: [{ kind: 'item', id: soup, name: 'Чечевичный суп' }] },
  })
  await api(page.request, catalogApi.saveMenuStyle, {
    body: { price: 'decimals', signs: [], noteEn: '', noteAr: '', thirdLanguage: 'ru' },
    branchId: company.branchId,
  })

  // The owner adds the heading in the section's own dialog.
  await page.goto(`/menu/menus/${menuId}`)
  await page.getByRole('button', { name: 'Rename Starters' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Add a heading' }).click()
  await dialog.getByLabel('Heading', { exact: true }).fill('Cold ones')
  await dialog.getByLabel('Heading in Arabic').fill('الباردة')
  await dialog.getByRole('checkbox', { name: 'Cold vine leaves' }).check()
  await expectGoodPage(page)
  await dialog.getByRole('button', { name: 'Save section' }).click()
  await expect(dialog).toBeHidden()

  const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const guest = await context.newPage()
  await guest.goto(`/order/${company.branchId}`)
  await expect(guest.getByRole('heading', { level: 3, name: 'Cold ones' })).toBeVisible()
  await expect(guest.getByRole('button', { name: /^Lentil soup/ })).toContainText('Чечевичный суп')
  await expectGoodPage(guest)
  await context.close()

  await page.goto(`/print/menu/${menuId}`)
  await expect(page.getByRole('heading', { level: 3, name: /Cold ones/ })).toContainText('الباردة')
  await expect(page.getByRole('main')).toContainText('Чечевичный суп')
  await expectGoodPage(page)

  await page.goto('/pos')
  await page
    .getByRole('button', { name: /^Takeaway|^New takeaway|^Counter/ })
    .first()
    .click()
  const tile = page.getByRole('button', { name: /^Night grill/ })
  await expect(tile).toContainText('From 1 September')
  await expect(tile).toBeDisabled()
})
