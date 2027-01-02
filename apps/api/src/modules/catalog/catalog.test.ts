import { type Allergen, catalogApi, type ItemInput, identityApi, type Permission } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { z } from 'zod'
import { Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { resolveLines, returnPortions, sellableMenu, takePortions } from './index.ts'

let t: TestApp
let company: TestCompany
let brandId: string
let seeded: SeededMenu

beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())
beforeEach(async () => {
  t.clock.set('2027-01-01T12:00:00+04:00')
  company = await t.company({ alcoholLicensed: true })
  seeded = await seedMenu(t, company)
  brandId = seeded.brandId
})

const dish = (values: Partial<z.input<typeof ItemInput>> = {}): z.input<typeof ItemInput> => ({
  brandId,
  name: 'Kunafa',
  nameAr: 'كنافة',
  type: 'food',
  soldBy: 'portion',
  priceFils: 3_000,
  vatCategory: 'S',
  prepArea: 'pastry',
  picture: null,
  allergens: ['gluten', 'milk'],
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
  ...values,
})

async function draftMenu(nameAr: string | null = 'الحلويات') {
  const { id } = await company.owner.call(catalogApi.createMenu, {
    body: { brandId, name: 'Desserts', nameAr, channels: [], branchIds: null, schedule: null },
  })
  const section = await company.owner.call(catalogApi.createSection, {
    params: { id },
    body: { name: 'Sweets', nameAr: 'حلويات' },
  })
  return { menuId: id, sectionId: section.id }
}

const sellable = () => company.owner.call(catalogApi.sellableMenu, { query: { channel: 'waiter' } })
const events = (type: string) =>
  t.as(company, (ctx) =>
    ctx.tx.selectFrom('platform.event').select(['payload', 'branchId']).where('type', '=', type).execute(),
  )

/** A person whose own role holds exactly these permissions. */
async function withPermissions(permissions: Permission[]) {
  const roleId = newId()
  await company.owner.call(identityApi.saveRole, {
    params: { id: roleId },
    body: { name: `Role ${roleId.slice(-6)}`, permissions },
  })
  const email = `person-${roleId}@example.com`
  await company.owner.call(identityApi.createUser, {
    body: {
      name: 'Custom',
      email,
      password: 'correct horse battery',
      roles: [{ branchId: null, builtinRole: null, roleId }],
    },
  })
  const login = await t.anonymous().call(identityApi.login, {
    body: { email, password: 'correct horse battery' },
  })
  if (login.next !== 'done') throw new Error('Sign-in did not finish')
  return new Client(t.app, { token: login.token, branchId: company.branchId })
}

describe('menus and publishing', () => {
  it('lists what is missing, refuses to publish until it is fixed, then announces the menu', async () => {
    const { menuId, sectionId } = await draftMenu(null)
    await company.owner.call(catalogApi.createItem, {
      body: dish({ nameAr: null, allergensConfirmed: false, sectionId }),
    })
    const problems = await company.owner.call(catalogApi.checkMenu, { params: { id: menuId } })
    expect(
      problems
        .filter((p) => p.severity === 'error')
        .map((p) => `${p.kind}:${p.code}`)
        .sort(),
    ).toEqual(['item:allergens_not_checked', 'item:missing_arabic_name', 'menu:missing_arabic_name'])
    await expect(
      company.owner.call(catalogApi.publishMenu, { params: { id: menuId } }),
    ).rejects.toMatchObject({
      code: 'menu_not_ready',
    })

    const menu = await company.owner.call(catalogApi.getMenu, { params: { id: menuId } })
    const itemId = menu.sections[0]?.items[0]?.id ?? ''
    await company.owner.call(catalogApi.updateItem, { params: { id: itemId }, body: dish() })
    await company.owner.call(catalogApi.updateMenu, {
      params: { id: menuId },
      body: { brandId, name: 'Desserts', nameAr: 'الحلويات', channels: [], branchIds: null, schedule: null },
    })
    expect((await sellable()).items.map((i) => i.id)).not.toContain(itemId)
    await company.owner.call(catalogApi.publishMenu, { params: { id: menuId } })
    expect((await sellable()).items.map((i) => i.id)).toContain(itemId)
    expect(await events('catalog.menu_published')).toMatchObject([{ payload: { menuIds: [menuId] } }])
  })

  it('keeps a live menu lawful: a dish without Arabic cannot be slipped onto it', async () => {
    await expect(
      company.owner.call(catalogApi.createItem, {
        body: dish({ nameAr: null, sectionId: seeded.sectionId }),
      }),
    ).rejects.toMatchObject({ code: 'publish_missing_arabic_name' })
    // Nothing of the refused item is left behind.
    const items = await company.owner.call(catalogApi.listItems)
    expect(items.map((i) => i.name)).not.toContain('Kunafa')
    // Off the menu the same unfinished dish may be saved.
    const { id } = await company.owner.call(catalogApi.createItem, { body: dish({ nameAr: null }) })
    await expect(
      company.owner.call(catalogApi.addToSection, {
        params: { id: seeded.sectionId },
        body: { itemIds: [id] },
      }),
    ).rejects.toMatchObject({ code: 'publish_missing_arabic_name' })
  })

  it('never calls a dish on a live menu gluten free when it contains gluten', async () => {
    const claim = (allergens: Allergen[]) =>
      company.owner.call(catalogApi.createItem, {
        body: dish({ sectionId: seeded.sectionId, diets: ['gluten_free'], allergens }),
      })
    await expect(claim(['gluten'])).rejects.toMatchObject({ code: 'publish_diet_contradicts_allergens' })
    await expect(claim(['sesame'])).resolves.toBeDefined()
  })

  it('copies and reorders, and archiving takes a menu off sale', async () => {
    const copy = await company.owner.call(catalogApi.copyMenu, { params: { id: seeded.menuId } })
    const menu = await company.owner.call(catalogApi.getMenu, { params: { id: copy.id } })
    expect(menu).toMatchObject({ status: 'draft', name: 'Main menu (2)', itemCount: 5 })
    const section = menu.sections[0]
    const reversed = [...(section?.items ?? [])].reverse().map((i) => i.id)
    await company.owner.call(catalogApi.reorderItems, {
      params: { id: section?.id ?? '' },
      body: { ids: reversed },
    })
    const after = await company.owner.call(catalogApi.getMenu, { params: { id: copy.id } })
    expect(after.sections[0]?.items.map((i) => i.id)).toEqual(reversed)

    await company.owner.call(catalogApi.archiveMenu, { params: { id: seeded.menuId } })
    expect((await sellable()).items).toEqual([])
  })

  it('refuses to archive a dish that a live set menu needs', async () => {
    await expect(
      company.owner.call(catalogApi.archiveItem, { params: { id: seeded.items.margherita } }),
    ).rejects.toMatchObject({ code: 'publish_combo_without_choices' })
    await company.owner.call(catalogApi.archiveItem, { params: { id: seeded.items.steak } })
    expect((await sellable()).items.map((i) => i.id)).not.toContain(seeded.items.steak)
  })

  it('offers no alcohol in Sharjah, and leaves out what a branch does not sell', async () => {
    const sharjah = await company.owner.call(identityApi.createBranch, {
      body: { name: 'Majaz', emirate: 'SHJ', venueTypes: ['restaurant'] },
    })
    const there = async () =>
      (
        await company.owner.call(catalogApi.sellableMenu, {
          query: { channel: 'waiter' },
          branchId: sharjah.id,
        })
      ).items.map((i) => i.id)
    expect(await there()).not.toContain(seeded.items.mojito)
    const latte = await company.owner.call(catalogApi.getItem, { params: { id: seeded.items.latte } })
    await company.owner.call(catalogApi.updateItem, {
      params: { id: latte.id },
      body: { ...latte, notInBranches: [sharjah.id] },
    })
    expect(await there()).not.toContain(latte.id)
    expect((await sellable()).items.map((i) => i.id)).toContain(latte.id)
  })
})

describe('items, prices and who may change them', () => {
  it('records every price change and refuses to overwrite what someone else saved', async () => {
    const { id } = await company.owner.call(catalogApi.createItem, { body: dish() })
    const opened = await company.owner.call(catalogApi.getItem, { params: { id } })
    t.clock.advance({ minutes: 1 })
    await company.owner.call(catalogApi.updateItem, { params: { id }, body: { ...opened, priceFils: 3_500 } })
    await expect(
      company.owner.call(catalogApi.updateItem, { params: { id }, body: { ...opened, priceFils: 100 } }),
    ).rejects.toMatchObject({ code: 'changed_meanwhile' })
    const history = await company.owner.call(catalogApi.priceHistory, { query: { itemId: id } })
    expect(history.map((h) => [h.oldFils, h.newFils, h.byName])).toEqual([
      [3_000, 3_500, 'Owner'],
      [null, 3_000, 'Owner'],
    ])
  })

  it('changes many prices exactly as previewed, or not at all', async () => {
    const change = {
      all: false,
      sectionIds: [],
      itemTypes: ['drink' as const],
      itemIds: [seeded.items.margherita],
      kind: 'percent' as const,
      value: 1_000,
      roundToFils: 50 as const,
    }
    const preview = await company.owner.call(catalogApi.previewPrices, { body: change })
    expect(preview.map((r) => [r.name, r.oldFils, r.newFils])).toEqual([
      ['Latte', 2_000, 2_200],
      ['Margherita', 4_500, 4_950],
    ])
    const latte = await company.owner.call(catalogApi.getItem, { params: { id: seeded.items.latte } })
    await company.owner.call(catalogApi.updateItem, {
      params: { id: latte.id },
      body: { ...latte, priceFils: 2_100 },
    })
    await expect(
      company.owner.call(catalogApi.applyPrices, { body: { change, expected: preview } }),
    ).rejects.toMatchObject({ code: 'prices_changed' })
    const again = await company.owner.call(catalogApi.previewPrices, { body: change })
    await company.owner.call(catalogApi.applyPrices, { body: { change, expected: again } })
    const index = await company.owner.call(catalogApi.itemIndex)
    expect(index.find((i) => i.id === seeded.items.margherita)?.priceFils).toBe(4_950)
  })

  it('charges a branch its own price and happy hour only while it is on', async () => {
    const rule = (values: object) => ({
      name: 'Rule',
      itemIds: [seeded.items.latte],
      sectionIds: [],
      itemTypes: [],
      branchIds: null,
      channels: [],
      schedule: null,
      kind: 'fixed' as const,
      value: 2_500,
      priority: 0,
      ...values,
    })
    await company.owner.call(catalogApi.savePriceRule, {
      params: { id: newId() },
      body: rule({ branchIds: [company.branchId] }),
    })
    const happy = newId()
    await company.owner.call(catalogApi.savePriceRule, {
      params: { id: happy },
      body: rule({
        name: 'Happy hour',
        kind: 'percent_off',
        value: 5_000,
        priority: 10,
        schedule: { days: [], from: '17:00', to: '19:00' },
      }),
    })
    const latte = async () => (await sellable()).items.find((i) => i.id === seeded.items.latte)?.priceFils
    expect(await latte()).toBe(2_500)
    t.clock.set('2027-01-01T18:00:00+04:00')
    // Half of what the guest would otherwise pay in this branch, not half of the company's price.
    expect(await latte()).toBe(1_250)
    await company.owner.call(catalogApi.archivePriceRule, { params: { id: happy } })
    expect(await latte()).toBe(2_500)
  })

  it('keeps menu, price and sold-out rights apart', async () => {
    const editor = await withPermissions(['catalog.view_menu', 'catalog.manage_menu'])
    const latte = await editor.call(catalogApi.getItem, { params: { id: seeded.items.latte } })
    await editor.call(catalogApi.updateItem, { params: { id: latte.id }, body: { ...latte, calories: 120 } })
    await expect(
      editor.call(catalogApi.updateItem, {
        params: { id: latte.id },
        body: { ...latte, version: undefined, priceFils: 1 },
      }),
    ).rejects.toMatchObject({ status: 403 })
    await expect(editor.call(catalogApi.createItem, { body: dish() })).rejects.toMatchObject({ status: 403 })

    const kitchen = await t.person(company, 'kitchen')
    await kitchen.call(catalogApi.setAvailability, { body: { itemId: latte.id, action: 'sold_out' } })
    await expect(kitchen.call(catalogApi.createItem, { body: dish() })).rejects.toMatchObject({ status: 403 })
    await expect(
      kitchen.call(catalogApi.saveSettings, { body: { autoSoldOut: true } }),
    ).rejects.toMatchObject({ status: 403 })
    await expect(
      editor.call(catalogApi.setAvailability, { body: { itemId: latte.id, action: 'available' } }),
    ).rejects.toMatchObject({ status: 403 })
  })

  it('never shows or changes another company’s menu', async () => {
    const other = await t.company()
    await expect(
      other.owner.call(catalogApi.getMenu, { params: { id: seeded.menuId } }),
    ).rejects.toMatchObject({
      status: 404,
    })
    await expect(
      other.owner.call(catalogApi.getItem, { params: { id: seeded.items.latte } }),
    ).rejects.toMatchObject({ status: 404 })
    await expect(
      other.owner.call(catalogApi.setAvailability, {
        body: { itemId: seeded.items.latte, action: 'sold_out' },
      }),
    ).rejects.toMatchObject({ status: 404 })
    await expect(
      other.owner.call(catalogApi.availability, { branchId: company.branchId }),
    ).rejects.toMatchObject({ status: 404 })
    expect(await other.owner.call(catalogApi.listItems)).toEqual([])
  })
})

describe('sold out and countdowns', () => {
  const latteLine = (qty = 1_000) => ({ menuItemId: seeded.items.latte, qty, options: [] })
  const order = (qty = 1_000) =>
    t.as(company, (ctx) => resolveLines(ctx, { channel: 'waiter', lines: [latteLine(qty)] }))
  const take = (qty = 1_000) => t.as(company, (ctx) => takePortions(ctx, [latteLine(qty)]))
  const set = (body: object) =>
    company.owner.call(catalogApi.setAvailability, {
      body: { itemId: seeded.items.latte, action: 'sold_out', ...body },
    })
  const state = async (id = seeded.items.latte) =>
    (await company.owner.call(catalogApi.availability)).items.find((i) => i.itemId === id)?.state

  it('marks sold out for today, which ends when the business day closes', async () => {
    await set({})
    await expect(order()).rejects.toMatchObject({ code: 'sold_out' })
    expect(await events('catalog.availability_changed')).toMatchObject([
      { branchId: company.branchId, payload: { menuItemId: seeded.items.latte, soldOut: true } },
    ])
    // The test branch closes at 04:00 by default, so 2 a.m. is still today.
    t.clock.set('2027-01-02T02:00:00+04:00')
    expect(await state()).toMatchObject({ status: 'sold_out' })
    t.clock.set('2027-01-02T09:00:00+04:00')
    await expect(order()).resolves.toHaveLength(1)
    await t.app.worker.runDueSchedules()
    expect((await events('catalog.availability_changed')).at(-1)).toMatchObject({
      payload: { soldOut: false },
    })
  })

  it('is sold out only in the branch where someone said so', async () => {
    const second = await company.owner.call(identityApi.createBranch, {
      body: { name: 'Second', emirate: 'DXB', venueTypes: ['cafe'] },
    })
    await set({ for: 'manual' })
    const there = await company.owner.call(catalogApi.availability, { branchId: second.id })
    expect(there.items.find((i) => i.itemId === seeded.items.latte)?.state.status).toBe('available')
  })

  it('lets only one of two waiters sell the last portion', async () => {
    await set({ action: 'count', remaining: 1 })
    const results = await Promise.allSettled([take(), take()])
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected'])
    expect(results.find((r) => r.status === 'rejected')).toMatchObject({ reason: { code: 'sold_out' } })
    expect(await state()).toMatchObject({ status: 'sold_out', remaining: 0 })
    await t.as(company, (ctx) => returnPortions(ctx, [latteLine()]))
    expect(await state()).toMatchObject({ status: 'counting', remaining: 1 })
    expect(
      (await events('catalog.availability_changed')).map((e) => (e.payload as { soldOut: boolean }).soldOut),
    ).toEqual([true, false])
  })

  it('counts the same dish across lines and set menus', async () => {
    await set({ action: 'count', remaining: 3 })
    await expect(
      t.as(company, (ctx) =>
        takePortions(ctx, [
          latteLine(2_000),
          { menuItemId: seeded.items.lunch, qty: 2_000, choices: [{ menuItemId: seeded.items.latte }] },
        ]),
      ),
    ).rejects.toMatchObject({ code: 'sold_out' })
    expect(await state()).toMatchObject({ remaining: 3 })
    await take(3_000)
    expect(await state()).toMatchObject({ status: 'sold_out' })
  })

  /** What stock says about the latte: how many can still be made. */
  const report = (portions: number) => ({
    dishes: [
      {
        kind: 'item' as const,
        id: seeded.items.latte,
        portions,
        portionsPacked: portions,
        short: null,
        countNeeded: false,
        freshAt: '2027-01-01T07:00:00Z',
      },
    ],
  })
  const stock = async (portions: number) => {
    t.clock.advance({ minutes: 1 })
    await t.as(company, (ctx) => ctx.emit('stock.portions_changed', report(portions)))
    await t.drainEvents()
  }
  const follow = async () => {
    await company.owner.call(catalogApi.saveSettings, { body: { autoSoldOut: true } })
    await t.drainEvents()
  }

  it('follows stock only when the setting is on, and comes back with it', async () => {
    await stock(0)
    expect(await state()).toMatchObject({ status: 'available' })
    await follow()
    expect(await state()).toMatchObject({ status: 'sold_out', byStock: true })
    await stock(4)
    expect(await state()).toMatchObject({ status: 'available' })
  })

  it('never lets stock undo what a person switched off, and a person may overrule stock', async () => {
    await follow()
    await set({ for: 'manual' })
    await stock(0)
    await stock(4)
    expect(await state()).toMatchObject({ status: 'sold_out', byStock: false })
    await stock(0)
    await set({ action: 'available' })
    expect(await state()).toMatchObject({ status: 'available' })
    // Until the next delivery or count, not only until the next sale.
    await stock(0)
    expect(await state()).toMatchObject({ status: 'available' })
  })

  it('ignores an older stock message that arrives late or twice', async () => {
    await follow()
    const { noteStock } = await import('./application/stock-follow.ts')
    const say = (portions: number, at: string) =>
      t.as(company, (ctx) => noteStock(ctx, report(portions).dishes, at))
    await say(3, '2027-01-01T08:05:00Z')
    await say(0, '2027-01-01T08:00:00Z')
    expect(await state()).toMatchObject({ status: 'available' })
    await say(0, '2027-01-01T08:10:00Z')
    await say(0, '2027-01-01T08:10:00Z')
    expect(await state()).toMatchObject({ status: 'sold_out' })
    expect(await events('catalog.availability_changed')).toHaveLength(1)
  })

  it('shows a countdown on the menu guests order from', async () => {
    await set({ action: 'count', remaining: 2 })
    const latte = await t.as(company, async (ctx) =>
      (await sellableMenu(ctx, { channel: 'table_qr' })).items.find((i) => i.id === seeded.items.latte),
    )
    expect(latte).toMatchObject({ remaining: 2, soldOut: false })
    await expect(order(3_000)).rejects.toMatchObject({ code: 'sold_out' })
  })
})

describe('spreadsheets and paper', () => {
  const rows = [
    {
      section: 'Sweets',
      sectionAr: 'حلويات',
      name: 'Kunafa',
      nameAr: 'كنافة',
      price: '30',
      allergens: 'gluten, milk',
      allergensConfirmed: 'yes',
    },
    { name: 'Latte', price: '22' },
    { section: 'Sweets', name: 'Broken', price: 'ten' },
    { section: 'Sweets', name: 'No Arabic', price: '10' },
  ]
  const run = (apply: boolean) =>
    company.owner.call(catalogApi.importItems, {
      body: { brandId, menuId: seeded.menuId, apply, rows },
    })

  it('says what each row would do before saving anything, then does exactly that', async () => {
    const before = await company.owner.call(catalogApi.listItems)
    const check = await run(false)
    expect(check.rows.map((r) => [r.action, r.problems.map((p) => p.code)])).toEqual([
      ['create', []],
      ['update', []],
      ['skip', ['not_a_price']],
      ['skip', ['publish_missing_arabic_name']],
    ])
    expect(await company.owner.call(catalogApi.listItems)).toEqual(before)

    const done = await run(true)
    expect(done.rows).toEqual(check.rows)
    const items = await company.owner.call(catalogApi.listItems)
    expect(items.map((i) => i.name)).toContain('Kunafa')
    expect(items.map((i) => i.name)).not.toContain('No Arabic')
    // Only what the row said changed.
    expect(items.find((i) => i.name === 'Latte')).toMatchObject({
      priceFils: 2_200,
      allergens: ['milk'],
      type: 'drink',
    })
    const menu = await company.owner.call(catalogApi.getMenu, { params: { id: seeded.menuId } })
    expect(menu.sections.map((s) => [s.name, s.items.length])).toEqual([
      ['All', 5],
      ['Sweets', 1],
    ])
  })

  it('prints usual branch prices with sizes, without timed offers', async () => {
    await company.owner.call(catalogApi.savePriceRule, {
      params: { id: newId() },
      body: {
        name: 'Happy hour',
        itemIds: [],
        sectionIds: [],
        itemTypes: ['food'],
        branchIds: null,
        channels: [],
        schedule: { days: [], from: '00:00', to: '23:59' },
        kind: 'percent_off',
        value: 5_000,
        priority: 10,
      },
    })
    const printed = await company.owner.call(catalogApi.printableMenu, { params: { id: seeded.menuId } })
    const pizza = printed.sections[0]?.items.find((i) => i.id === seeded.items.margherita)
    expect(pizza).toMatchObject({ priceFils: 4_500, allergens: ['gluten', 'milk'] })
    expect(pizza?.sizes).toMatchObject([{ priceFils: 4_500 }, { name: 'Large', priceFils: 6_000 }])
  })

  it('copies an item with its sizes and set steps, without its barcode', async () => {
    const lunch = await company.owner.call(catalogApi.getItem, { params: { id: seeded.items.lunch } })
    await company.owner.call(catalogApi.updateItem, {
      params: { id: lunch.id },
      body: { ...lunch, barcode: '123' },
    })
    const { id } = await company.owner.call(catalogApi.copyItem, { params: { id: lunch.id } })
    const copy = await company.owner.call(catalogApi.getItem, { params: { id } })
    expect(copy).toMatchObject({ name: 'Lunch set (2)', barcode: null, placements: [] })
    expect(copy.comboSteps.map((s) => s.choices.length)).toEqual([1, 2])
  })
})
