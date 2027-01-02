import { catalogApi, devicesApi, orderingApi, stockApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { seedTables } from '../../../test/floor-fixture.ts'
import { type Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { saveFile } from '../../platform/files.ts'

// One transparent pixel.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
)

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let tables: Awaited<ReturnType<typeof seedTables>>
let kitchen: Client
let waiter: Client
const milk = newId()
const oatDrink = newId()
const beans = newId()
const cup = newId()

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  menu = await seedMenu(t, company)
  tables = await seedTables(t, company)
  kitchen = await t.person(company, 'kitchen', { name: 'Chef' })
  waiter = await t.person(company, 'waiter', { name: 'Sara' })
  for (const [id, name, unit, category] of [
    [milk, 'Milk', 'ml', 'dairy'],
    [oatDrink, 'Oat drink', 'ml', 'dairy'],
    [beans, 'Coffee beans', 'g', 'dry'],
    [cup, 'Paper cup', 'pc', 'packaging'],
  ] as const) {
    await company.owner.call(stockApi.saveIngredient, {
      params: { id },
      body: { name, baseUnit: unit, category },
    })
  }
  await company.owner.call(stockApi.saveRecipe, {
    params: { kind: 'item', id: menu.items.latte },
    body: {
      outputQty: 1_000,
      method: 'Pull a double shot\n\nSteam the milk\nPour',
      lines: [
        { ingredientId: beans, qty: 18_000 },
        { ingredientId: milk, qty: 200_000 },
        { ingredientId: cup, qty: 1_000 },
      ],
    },
  })
  await company.owner.call(stockApi.saveRecipe, {
    params: { kind: 'option', id: menu.options.Oat ?? '' },
    body: {
      outputQty: 1_000,
      lines: [
        { ingredientId: milk, qty: 0, mode: 'remove' },
        { ingredientId: oatDrink, qty: 200_000, mode: 'add' },
      ],
    },
  })
  await t.drainEvents()
})
afterAll(() => t.close())

const settings = async (change: Record<string, unknown>) => {
  const now = await company.owner.call(orderingApi.settings)
  await company.owner.call(orderingApi.saveSettings, { body: { ...now, ...change } })
}
const send = async (table: string, lines: { menuItemId: string; qty: number; options?: string[] }[]) => {
  const order = await waiter.call(orderingApi.openOrder, {
    body: { channel: 'waiter', tableIds: [table] },
  })
  await waiter.call(orderingApi.addLines, {
    params: { id: order.id },
    body: {
      send: true,
      holdCourses: [],
      lines: lines.map((l) => ({
        menuItemId: l.menuItemId,
        qty: l.qty * 1_000,
        options: (l.options ?? []).map((name) => ({ optionId: menu.options[name] ?? '', qty: 1 })),
      })),
    },
  })
  const board = await kitchen.call(orderingApi.kitchen, { query: {} })
  return { order, board, tickets: board.tickets.filter((k) => k.orderId === order.id) }
}
const card = (id: string | undefined, client = kitchen) =>
  client.call(orderingApi.recipeCard, { params: { id: id ?? '' } })

describe('the recipe card', () => {
  it('is off until the branch switches it on', async () => {
    expect((await kitchen.call(orderingApi.kitchen, { query: {} })).recipeCards).toBe(false)
    await settings({ recipeCards: true })
    expect((await kitchen.call(orderingApi.kitchen, { query: {} })).recipeCards).toBe(true)
  })

  it('gives one portion as it was ordered, with the swap made and no packaging or cost', async () => {
    const { tickets } = await send(tables.T1, [{ menuItemId: menu.items.latte, qty: 2, options: ['Oat'] }])
    const made = await card(tickets[0]?.lines[0]?.id)
    expect(made.ingredients.map((i) => [i.name, i.qty, i.unit]).sort()).toEqual([
      ['Coffee beans', 18_000, 'g'],
      ['Oat drink', 200_000, 'ml'],
    ])
    expect(made.options.map((o) => o.name)).toContain('Oat')
    expect(made.steps).toEqual(['Pull a double shot', 'Steam the milk', 'Pour'])
    expect(JSON.stringify(made)).not.toMatch(/cost/i)
  })

  it('says so when a dish has no recipe, and is not for waiters', async () => {
    const { tickets } = await send(tables.T2, [
      { menuItemId: menu.items.margherita, qty: 1, options: ['Large'] },
    ])
    const line = tickets[0]?.lines[0]?.id
    expect((await card(line)).ingredients).toEqual([])
    await expect(card(line, waiter)).rejects.toMatchObject({ status: 403 })
    await expect(card(newId())).rejects.toMatchObject({ status: 404 })
  })
})

describe('the right plate', () => {
  const page = () => company.owner.call(stockApi.recipeBookPage, { params: { id: menu.items.latte } })
  const write = (language: 'hi' | 'ur', text: string, client = company.owner) =>
    client.call(stockApi.saveRecipeSteps, { params: { id: menu.items.latte, language }, body: { text } })
  const latteCard = async (language?: 'hi' | 'ur') => {
    const { tickets } = await send(tables.T4, [{ menuItemId: menu.items.latte, qty: 1 }])
    return kitchen.call(orderingApi.recipeCard, {
      params: { id: tickets.at(-1)?.lines[0]?.id ?? '' },
      query: language ? { language } : {},
    })
  }

  it('shows each cook the steps written in their language, and the recipe’s own otherwise', async () => {
    await write('hi', 'डबल शॉट निकालें\n\nदूध गरम करें')
    expect((await latteCard('hi')).steps).toEqual(['डबल शॉट निकालें', 'दूध गरम करें'])
    expect(await latteCard('hi')).toMatchObject({ stepsLanguage: 'hi' })
    expect(await latteCard('ur')).toMatchObject({
      stepsLanguage: null,
      steps: ['Pull a double shot', 'Steam the milk', 'Pour'],
    })
    expect((await latteCard()).stepsLanguage).toBeNull()
    await expect(write('ur', 'x', kitchen)).rejects.toMatchObject({ status: 403 })
  })

  it('never shows steps written for a recipe that has since changed', async () => {
    const saved = await company.owner.call(stockApi.recipe, {
      params: { kind: 'item', id: menu.items.latte },
    })
    await company.owner.call(stockApi.saveRecipe, {
      params: { kind: 'item', id: menu.items.latte },
      body: {
        outputQty: 1_000,
        method: 'Pull a single shot\nSteam the milk',
        lines: saved.lines.map((l) => ({ ingredientId: l.ingredientId, qty: l.qty })),
      },
    })
    expect(await latteCard('hi')).toMatchObject({
      stepsLanguage: null,
      steps: ['Pull a single shot', 'Steam the milk'],
    })
    expect((await page()).translations).toMatchObject([{ language: 'hi', stale: true }])
    await write('hi', '')
    expect((await page()).translations).toEqual([])
  })

  it('brings the photos of the finished plate, and locks the steps with the recipe', async () => {
    const { id } = await t.as(company, (ctx) =>
      saveFile(ctx, { data: PNG, mime: 'image/png', origin: 'document', isPublic: false }),
    )
    await company.owner.call(stockApi.addRecipePhoto, {
      params: { id: menu.items.latte },
      body: { fileId: id },
    })
    expect((await latteCard()).platePhotoIds).toEqual([id])
    await company.owner.call(stockApi.approveRecipe, {
      params: { id: menu.items.latte },
      body: { approved: true },
    })
    await expect(write('hi', 'नया')).rejects.toMatchObject({ code: 'recipe_locked' })
  })
})

describe('cooking so that a ticket is ready together', () => {
  const times = async (id: string, prepMinutes: number) => {
    const { id: _, ...item } = await company.owner.call(catalogApi.getItem, { params: { id } })
    await company.owner.call(catalogApi.updateItem, {
      params: { id },
      body: { ...item, prepMinutes } as never,
    })
  }
  const of = (tickets: Awaited<ReturnType<typeof send>>['tickets']) =>
    Object.fromEntries(tickets.flatMap((k) => k.lines).map((l) => [l.name, l.startAfterMinutes]))

  it('says nothing until the branch asks for it', async () => {
    await times(menu.items.steak, 18)
    await times(menu.items.margherita, 12)
    const { tickets } = await send(tables.T3, [
      { menuItemId: menu.items.steak, qty: 1 },
      { menuItemId: menu.items.margherita, qty: 1 },
    ])
    expect(Object.values(of(tickets))).toEqual([null, null])
  })

  it('has the longest started first, and counts from when the kitchen starts', async () => {
    await settings({ cookTogether: true })
    const board = await kitchen.call(orderingApi.kitchen, { query: {} })
    const ticket = board.tickets.find((k) => k.lines.length === 2)
    expect(of(ticket ? [ticket] : [])).toEqual({ 'Steak by weight': 0, Margherita: 6 })
    expect(ticket?.startedAt).toBeNull()
    await kitchen.call(orderingApi.bumpTicket, { params: { id: ticket?.id ?? '' }, body: { from: 'new' } })
    const started = (await kitchen.call(orderingApi.kitchen, { query: {} })).tickets.find(
      (k) => k.id === ticket?.id,
    )
    expect(started?.startedAt).toBe(t.clock.now().toISOString())
  })
})

describe('the bag of a takeaway order', () => {
  const takeaway = async () => {
    const order = await waiter.call(orderingApi.openOrder, {
      body: { channel: 'takeaway', customerName: 'Noor' },
    })
    await waiter.call(orderingApi.updateOrder, { params: { id: order.id }, body: { allergies: ['peanuts'] } })
    await waiter.call(orderingApi.addLines, {
      params: { id: order.id },
      body: {
        send: true,
        holdCourses: [],
        lines: [{ menuItemId: menu.items.latte, qty: 2_000, options: [] }],
      },
    })
    const ticket = (await kitchen.call(orderingApi.kitchen, { query: {} })).tickets.find(
      (k) => k.orderId === order.id,
    )
    const id = ticket?.id ?? ''
    const bump = (from: 'new' | 'preparing' | 'ready') =>
      kitchen.call(orderingApi.bumpTicket, { params: { id }, body: { from, sawAllergies: ['peanuts'] } })
    await bump('new')
    await bump('new')
    await bump('preparing')
    return { order, bump, ticket }
  }
  const packing = (id: string) => kitchen.call(orderingApi.packing, { params: { id } })
  const tick = (id: string, key: string, checked = true) =>
    kitchen.call(orderingApi.tickPacking, { params: { id }, body: { key, checked } })
  const done = (id: string, bags: number) =>
    kitchen.call(orderingApi.finishPacking, { params: { id }, body: { bags } })
  const tickAll = async (id: string) => {
    const bag = await packing(id)
    for (const entry of [...bag.items, ...bag.extras]) await tick(id, entry.key)
  }
  const labels = () =>
    t.as({ ...company, branchId: company.branchId }, (ctx) =>
      ctx.tx
        .selectFrom('devices.job')
        .select(['title'])
        .where('kind', '=', 'label')
        .orderBy('title')
        .execute(),
    )

  it('goes out without a check where the branch does not ask for one', async () => {
    const { bump, ticket } = await takeaway()
    expect(ticket?.toPack).toBe(false)
    await expect(bump('ready')).resolves.toBeTruthy()
  })

  it('cannot be handed over until everything is ticked, sauces too', async () => {
    await settings({ packCheck: true })
    const { order, bump } = await takeaway()
    const board = await kitchen.call(orderingApi.kitchen, { query: {} })
    expect(board.toHandOut.find((k) => k.orderId === order.id)?.toPack).toBe(true)
    await expect(bump('ready')).rejects.toMatchObject({ code: 'pack_check' })
    await expect(waiter.call(orderingApi.serve, { params: { id: order.id } })).rejects.toMatchObject({
      code: 'pack_check',
    })

    const bag = await packing(order.id)
    expect(bag.items.map((i) => [i.name, i.qty])).toEqual([['Latte', 2_000]])
    expect(bag.extras.map((e) => e.name)).toEqual(['Cutlery', 'Napkins', 'Sauces'])
    expect(bag.allergies).toEqual(['peanuts'])
    await tick(order.id, bag.items[0]?.key ?? '')
    await expect(done(order.id, 1)).rejects.toMatchObject({ code: 'bag_not_ticked' })
    await tickAll(order.id)
    expect((await done(order.id, 2)).packed).toBe(true)
    await expect(bump('ready')).resolves.toBeTruthy()
  })

  it('prints one label for each bag, and again only when asked again', async () => {
    // Earlier bags are dealt with first, while there is no printer to print them.
    await t.drainEvents()
    await company.owner.call(devicesApi.addPeripheral, {
      body: { kind: 'printer', name: 'Labels', connection: 'test', routes: [{ use: 'label' }] } as never,
    })
    const { order } = await takeaway()
    await tickAll(order.id)
    await done(order.id, 2)
    await t.drainEvents()
    const number = `#${order.number}`
    expect((await labels()).map((l) => l.title)).toEqual([`${number} 1/2`, `${number} 2/2`])
    await done(order.id, 2)
    await t.drainEvents()
    expect(await labels()).toHaveLength(4)
  })

  it('opens again when something is sent after it was closed', async () => {
    const { order } = await takeaway()
    await tickAll(order.id)
    await done(order.id, 1)
    await waiter.call(orderingApi.addLines, {
      params: { id: order.id },
      body: {
        send: true,
        holdCourses: [],
        lines: [{ menuItemId: menu.items.latte, qty: 1_000, options: [] }],
      },
    })
    expect((await packing(order.id)).packed).toBe(false)
  })

  it('is not asked for food eaten at a table', async () => {
    const { order } = await send(tables.T4, [{ menuItemId: menu.items.latte, qty: 1 }])
    await expect(tick(order.id, 'extra:Sauces')).rejects.toMatchObject({ code: 'no_bag' })
  })
})
