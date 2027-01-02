import { stockApi as api, purchasingApi as buy, type EventPayload, identityApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { allergensOf, expectedCost } from './index.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

interface World {
  company: TestCompany
  menu: SeededMenu
  beef: string
  cheese: string
  onion: string
  box: string
  sauce: string
  tomato: string
  supplier: string
}
let w: World

const ingredient = async (company: TestCompany, body: object) => {
  const id = crypto.randomUUID()
  await company.owner.call(api.saveIngredient, { params: { id }, body: body as never })
  return id
}
const line = (
  ingredientId: string,
  qty: number,
  extra: { mode?: 'add' | 'remove'; channels?: 'takeaway'[] } = {},
) => ({
  ingredientId,
  qty,
  ...extra,
})
const recipe = (company: TestCompany, kind: 'item' | 'option' | 'prep', id: string, body: object) =>
  company.owner.call(api.saveRecipe, { params: { kind, id }, body: { outputQty: 1_000, ...body } as never })

/** Enters a bill for goods that have just arrived, in base units. */
async function bill(
  world: Pick<World, 'company' | 'supplier'>,
  number: string,
  lines: [string, number, number][],
) {
  await world.company.owner.call(buy.postBill, {
    body: {
      supplierId: world.supplier,
      number,
      date: '2027-01-01',
      receiveNow: true,
      lines: lines.map(([ingredientId, qty, netFils]) => ({
        account: 'stock' as const,
        description: 'goods',
        ingredientId,
        qty,
        netFils,
        vatFils: 0,
      })),
    },
  })
  await t.drainEvents()
}

const emit = <N extends 'ordering.lines_sent' | 'ordering.line_voided'>(
  company: TestCompany,
  name: N,
  payload: EventPayload<N>,
) => t.as(company, (ctx) => ctx.emit(name, payload))

const about = (orderId: string) => ({
  orderId,
  channel: 'waiter' as const,
  guestId: null,
  tableIds: [],
  businessDay: '2027-01-01',
})
const sold = (menuItemId: string, qty = 1_000, options: string[] = []) => ({
  lineId: crypto.randomUUID(),
  menuItemId,
  qty,
  options: options.map((name) => ({ optionId: w.menu.options[name] ?? '', qty: 1 })),
})
async function send(company: TestCompany, ...lines: ReturnType<typeof sold>[]) {
  await emit(company, 'ordering.lines_sent', { ...about(crypto.randomUUID()), lines })
  await t.drainEvents()
}
const row = async (company: TestCompany, id: string) =>
  (await company.owner.call(api.list)).find((r) => r.id === id) ?? expect.fail('no such ingredient')
const events = (company: TestCompany, type: string) =>
  t.as(company, async (ctx) =>
    (
      await ctx.tx
        .selectFrom('platform.event')
        .select('payload')
        .where('type', '=', type)
        .orderBy('id')
        .execute()
    ).map((e) => e.payload as Record<string, never>),
  )

beforeEach(async () => {
  const company = await t.company()
  const menu = await seedMenu(t, company)
  const supplier = crypto.randomUUID()
  await company.owner.call(buy.saveSupplier, { params: { id: supplier }, body: { name: 'Gulf Foods' } })
  const g = { baseUnit: 'g' as const }
  const beef = await ingredient(company, { name: 'Beef mince', category: 'meat', ...g, allergens: [] })
  const cheese = await ingredient(company, {
    name: 'Mozzarella',
    category: 'dairy',
    ...g,
    allergens: ['milk'],
  })
  const onion = await ingredient(company, { name: 'Onion', ...g, category: 'vegetables', usableBp: 8_000 })
  const box = await ingredient(company, { name: 'Pizza box', category: 'packaging', baseUnit: 'pc' })
  const tomato = await ingredient(company, { name: 'Tomato', category: 'vegetables', ...g })
  const sauce = await ingredient(company, { name: 'Pizza sauce', category: 'other', ...g, kind: 'prepared' })
  w = { company, menu, supplier, beef, cheese, onion, box, tomato, sauce }
  await recipe(company, 'prep', sauce, { outputQty: 1_000_000, lines: [line(tomato, 2_000_000)] })
  await recipe(company, 'item', menu.items.margherita, {
    lines: [
      line(beef, 100_000),
      line(cheese, 120_000),
      line(onion, 40_000),
      line(sauce, 80_000),
      line(box, 1_000, { channels: ['takeaway'] }),
    ],
  })
  await recipe(company, 'option', menu.options.Large ?? '', { scaleBp: 15_000, lines: [] })
  await recipe(company, 'option', menu.options['Extra cheese'] ?? '', { lines: [line(cheese, 50_000)] })
  await recipe(company, 'option', menu.options['No onion'] ?? '', {
    lines: [line(onion, 0, { mode: 'remove' })],
  })
  // AED 40 per kg beef, 30 cheese, 4 onion, 5 tomato.
  await bill(w, 'B1', [
    [beef, 10_000_000, 40_000],
    [cheese, 10_000_000, 30_000],
    [onion, 10_000_000, 4_000],
    [tomato, 20_000_000, 10_000],
  ])
})

describe('selling takes ingredients out of stock', () => {
  it('uses as much of a swapped milk as the dish and size used of the other, in stock and in cost', async () => {
    const company = w.company
    const drinks = { baseUnit: 'ml' as const, category: 'drinks' }
    const milk = await ingredient(company, { name: 'Full fat milk', ...drinks, allergens: ['milk'] })
    const oat = await ingredient(company, { name: 'Oat drink', ...drinks, allergens: ['gluten'] })
    // AED 6 a litre of milk, 12 of oat drink.
    await bill(w, 'SWAP-1', [
      [milk, 10_000_000, 6_000],
      [oat, 10_000_000, 12_000],
    ])
    // The fixture's latte stands in for the cappuccino and its mojito for the flat white; Large is half as much again.
    const cappuccino = w.menu.items.latte
    const flatWhite = w.menu.items.mojito
    const large = w.menu.options.Large ?? ''
    const oatOption = w.menu.options.Oat ?? ''
    const small = await t.as(company, async (ctx) => {
      const of = await ctx.tx
        .selectFrom('catalog.option')
        .select(['groupId', 'companyId'])
        .where('id', '=', large)
        .executeTakeFirstOrThrow()
      const id = ctx.newId()
      await ctx.tx
        .insertInto('catalog.option')
        .values({ id, ...of, name: 'Small', position: 2 })
        .execute()
      return id
    })
    await recipe(company, 'item', cappuccino, { lines: [line(milk, 150_000)] })
    await recipe(company, 'item', flatWhite, { lines: [line(milk, 130_000)] })
    await recipe(company, 'option', small, { scaleBp: 7_500, lines: [] })
    await recipe(company, 'option', oatOption, {
      lines: [line(oat, 180_000), line(milk, 0, { mode: 'remove' })],
    })
    const drink = (menuItemId: string, optionIds: string[]) => ({
      ...sold(menuItemId),
      options: optionIds.map((optionId) => ({ optionId, qty: 1 })),
    })
    const lines = [drink(cappuccino, [large, oatOption]), drink(flatWhite, [small, oatOption])]
    await emit(company, 'ordering.lines_sent', { ...about(crypto.randomUUID()), lines })
    await t.drainEvents()

    expect((await row(company, milk)).onHandQty).toBe(10_000_000)
    // 225 ml in the large cappuccino and 97.5 ml in the small flat white.
    expect((await row(company, oat)).onHandQty).toBe(10_000_000 - 225_000 - 97_500)
    const costed = (await events(company, 'stock.sale_costed')).at(-1)
    expect(costed).toMatchObject({ lines: [{ costFils: 270 }, { costFils: 117 }] })
  })

  it('deducts through sizes, extras, removals and prepared items, once, and freezes the cost', async () => {
    const plain = sold(w.menu.items.margherita)
    const big = sold(w.menu.items.margherita, 2_000, ['Large', 'Extra cheese', 'No onion'])
    const payload = { ...about(crypto.randomUUID()), lines: [plain, big] }
    await emit(w.company, 'ordering.lines_sent', payload)
    await emit(w.company, 'ordering.lines_sent', payload)
    await t.drainEvents()

    expect((await row(w.company, w.beef)).onHandQty).toBe(10_000_000 - 100_000 - 300_000)
    expect((await row(w.company, w.cheese)).onHandQty).toBe(10_000_000 - 120_000 - 460_000)
    expect((await row(w.company, w.onion)).onHandQty).toBe(10_000_000 - 50_000)
    // 80 g of sauce is 160 g of tomato; the large ones use 240 g of sauce.
    expect((await row(w.company, w.tomato)).onHandQty).toBe(20_000_000 - 160_000 - 480_000)
    const [costed, ...again] = await events(w.company, 'stock.sale_costed')
    expect(again).toEqual([])
    // Beef 4.00, cheese 3.60, onion 50 g as bought 0.20, sauce 0.80.
    expect(costed).toMatchObject({ lines: [{ costFils: 860, incomplete: false }, expect.anything()] })
  })

  it('keeps the old cost when the recipe or the price changes', async () => {
    await send(w.company, sold(w.menu.items.margherita))
    await recipe(w.company, 'item', w.menu.items.margherita, { lines: [line(w.beef, 200_000)] })
    await send(w.company, sold(w.menu.items.margherita))
    const costs = (await events(w.company, 'stock.sale_costed')).map((e) => e.costFils)
    expect(costs.sort()).toEqual([800, 860])
    const engineering = await w.company.owner.call(api.menuEngineering, {
      query: { from: '2027-01-01', to: '2027-01-01' },
    })
    expect(engineering.rows[0]).toMatchObject({ sold: 2, costFils: 830 })
  })

  it('never loses a movement when sales arrive at the same moment', async () => {
    for (let i = 0; i < 6; i++) {
      await emit(w.company, 'ordering.lines_sent', {
        ...about(crypto.randomUUID()),
        lines: [sold(w.menu.items.margherita)],
      })
    }
    await Promise.all(Array.from({ length: 6 }, () => t.app.worker.deliverNext()))
    await t.drainEvents()
    expect((await row(w.company, w.beef)).onHandQty).toBe(10_000_000 - 6 * 100_000)
  })

  it('puts back what was not made, and keeps what was', async () => {
    const a = sold(w.menu.items.margherita, 3_000)
    const b = sold(w.menu.items.margherita)
    await send(w.company, a, b)
    const voided = (l: typeof a, qty: number, made: boolean) =>
      emit(w.company, 'ordering.line_voided', {
        ...about(crypto.randomUUID()),
        line: { ...l, qty },
        made,
        reason: 'changed mind',
        valueFils: 0,
      })
    await voided(a, 1_000, false)
    await voided(a, 2_000, false)
    await voided(b, 1_000, true)
    await t.drainEvents()
    expect((await row(w.company, w.beef)).onHandQty).toBe(10_000_000 - 100_000)
    const back = await events(w.company, 'stock.value_changed')
    expect(
      back.filter((e) => String(e.kind) === 'sale_reversed').reduce((s, e) => s + Number(e.valueFils), 0),
    ).toBe(2_580)
  })

  it('sends low, empty and back again exactly when the level is crossed', async () => {
    await w.company.owner.call(api.saveLevel, { params: { id: w.beef }, body: { reorderQty: 5_000_000 } })
    const sell = (qty: number) => send(w.company, sold(w.menu.items.margherita, qty))
    await sell(49_000)
    expect(await events(w.company, 'stock.low')).toEqual([])
    await sell(2_000)
    await sell(1_000)
    expect(await events(w.company, 'stock.low')).toEqual([
      { ingredientId: w.beef, name: 'Beef mince', onHandQty: 4_900_000, reorderQty: 5_000_000 },
    ])
    await sell(60_000)
    expect(
      (await events(w.company, 'stock.depleted')).filter((e) => String(e.ingredientId) === w.beef),
    ).toEqual([{ ingredientId: w.beef, menuItemIds: [w.menu.items.margherita] }])
    expect((await row(w.company, w.beef)).toFix).toBe(true)
    await bill(w, 'B2', [[w.beef, 8_000_000, 32_000]])
    expect(
      (await events(w.company, 'stock.replenished')).some((e) => String(e.ingredientId) === w.beef),
    ).toBe(true)
    const alerts = await w.company.owner.call(identityApi.listNotifications, { query: {} })
    expect(alerts.items.filter((n) => n.kind === 'stock.low')).toHaveLength(1)
  })

  it('says at once that meat fell under 5 kg, once for each fall', async () => {
    const level = (id: string, reorderQty: number) =>
      w.company.owner.call(api.saveLevel, { params: { id }, body: { reorderQty } })
    await level(w.beef, 5_000_000)
    const told = async () =>
      (await w.company.owner.call(identityApi.listNotifications, { query: {} })).items.filter(
        (n) => n.kind === 'stock.low',
      )
    const sell = (pizzas: number) => send(w.company, sold(w.menu.items.margherita, pizzas * 1_000))
    // 10 kg of mince, 100 g a pizza. 50 pizzas leave exactly 5 kg, which is not under it.
    await sell(50)
    expect(await told()).toEqual([])
    await sell(1)
    expect(await told()).toMatchObject([
      {
        params: { name: 'Beef mince', onHand: '4.9 kg', level: '5 kg' },
        link: `/stock?item=${w.beef}`,
      },
    ])
    await sell(10)
    expect(await told()).toHaveLength(1)
    // Filled up again, then sold down again: that is a new fall.
    await bill(w, 'B3', [[w.beef, 8_000_000, 32_000]])
    await sell(75)
    expect(await told()).toHaveLength(2)
  })

  it('names everything one sale takes under its level in one message', async () => {
    const level = (id: string, reorderQty: number) =>
      w.company.owner.call(api.saveLevel, { params: { id }, body: { reorderQty } })
    await level(w.beef, 9_950_000)
    await level(w.cheese, 9_950_000)
    await send(w.company, sold(w.menu.items.margherita))
    const alerts = await w.company.owner.call(identityApi.listNotifications, { query: {} })
    const low = alerts.items.filter((n) => n.kind.startsWith('stock.low'))
    expect(low).toMatchObject([{ kind: 'stock.low_several', link: '/stock?show=low' }])
    expect(String(low[0]?.params.names).split(', ').sort()).toEqual([
      'Beef mince (9.9 kg)',
      'Mozzarella (9.88 kg)',
    ])
  })

  it('tells the branch once each morning, in one message, everything that has to be ordered', async () => {
    const level = (id: string, reorderQty: number) =>
      w.company.owner.call(api.saveLevel, { params: { id }, body: { reorderQty } })
    await level(w.beef, 20_000_000)
    await level(w.cheese, 30_000_000)
    const lowList = async () =>
      (await w.company.owner.call(identityApi.listNotifications, { query: {} })).items.filter(
        (n) => n.kind === 'stock.low_list',
      )
    // 08:00, before the message goes out.
    t.clock.set('2027-01-02T04:00:00Z')
    await t.app.worker.runDueSchedules()
    expect(await lowList()).toEqual([])
    t.clock.set('2027-01-02T05:30:00Z')
    await t.app.worker.runDueSchedules()
    await t.app.worker.runDueSchedules()
    expect(await lowList()).toMatchObject([
      { kind: 'stock.low_list', params: { count: 2 }, link: '/stock?show=low' },
    ])
    expect(
      String((await lowList())[0]?.params.names)
        .split(', ')
        .sort(),
    ).toEqual(['Beef mince', 'Mozzarella'])
    // The next morning it is said again, as long as it is still low.
    t.clock.set('2027-01-03T05:30:00Z')
    await t.app.worker.runDueSchedules()
    expect(await lowList()).toHaveLength(2)
    t.clock.set('2027-01-01T08:00:00Z')
  })

  it('leaves a café without recipes completely alone', async () => {
    await send(w.company, sold(w.menu.items.latte))
    expect(await events(w.company, 'stock.sale_costed')).toEqual([])
    await t.as(w.company, async (ctx) => {
      const moved = await ctx.tx
        .selectFrom('stock.movement')
        .select('id')
        .where('kind', '=', 'sale')
        .execute()
      expect(moved).toEqual([])
    })
  })
})

describe('what a dish costs', () => {
  it('follows the chosen costing method and shows the effect before saving', async () => {
    const owner = w.company.owner
    await bill(w, 'B2', [[w.beef, 1_000_000, 5_000]])
    await bill(w, 'B3', [[w.beef, 1_000_000, 6_000]])
    const dish = async () =>
      (await owner.call(api.dishes)).find((d) => d.menuItemId === w.menu.items.margherita) ??
      expect.fail('no dish')
    const settings = await owner.call(api.costing)
    // Average of three, weighted: 51,000 fils for 12 kg.
    expect((await dish()).costFils).toBe(885)
    const preview = await owner.call(api.previewCosting, { body: { method: { kind: 'last_bill' } } })
    expect(preview[0]).toMatchObject({ beforeFils: 885, afterFils: 1_060 })
    await owner.call(api.saveCosting, { body: { ...settings, method: { kind: 'last_bill' } } })
    expect(await dish()).toMatchObject({
      costFils: 1_060,
      netPriceFils: 4_286,
      marginFils: 3_226,
      suggestedPriceFils: 3_725,
    })
    const detail = await owner.call(api.detail, { params: { id: w.beef } })
    expect(detail.prices.map((p) => p.unitCostMicro).sort()).toEqual([40_000, 50_000, 60_000])
    expect(detail.usedIn.map((d) => d.menuItemId)).toEqual([w.menu.items.margherita])
    const rises = async () =>
      (await owner.call(identityApi.listNotifications, { query: {} })).items.filter(
        (n) => n.kind === 'stock.dish_cost_up',
      )
    expect(await rises()).toEqual([])
    await bill(w, 'B4', [[w.beef, 1_000_000, 9_000]])
    expect(await rises()).toMatchObject([{ params: { name: 'Margherita', before: '10.60', after: '13.60' } }])
    await t.as(w.company, async (ctx) => {
      expect((await expectedCost(ctx, [sold(w.menu.items.margherita, 2_000)])).costFils).toBe(2_720)
    })
  })

  it('refuses a prepared item that contains itself and hides money from people who may not see it', async () => {
    await expect(
      recipe(w.company, 'prep', w.sauce, { outputQty: 1_000, lines: [line(w.sauce, 1_000)] }),
    ).rejects.toMatchObject({ code: 'recipe_loop' })
    const cook = await t.person(w.company, 'kitchen')
    await expect(cook.call(api.dishes)).rejects.toMatchObject({ status: 403 })
    expect((await cook.call(api.list)).every((r) => r.unitCostMicro === null && r.valueFils === null)).toBe(
      true,
    )
    const waiter = await t.person(w.company, 'waiter')
    await expect(waiter.call(api.list)).rejects.toThrow(/^40[34] /)
    const other = await t.company()
    expect(await other.owner.call(api.list)).toEqual([])
    await expect(other.owner.call(api.detail, { params: { id: w.beef } })).rejects.toMatchObject({
      status: 404,
    })
  })
})

describe('counting, waste, preparation and transfers', () => {
  it('walks a shelf in the order set, knows printed codes, and compares a late entry with that moment', async () => {
    const company = w.company
    const sheetOf = async () => {
      const { id } = await company.owner.call(api.startCount, { body: { kind: 'full' } })
      return { id, ...(await company.owner.call(api.countSheet, { params: { id } })) }
    }
    const first = await sheetOf()
    const order = [w.tomato, w.beef, w.onion]
    await company.owner.call(api.arrangeShelf, { body: { ingredientIds: order } })
    await company.owner.call(api.linkBarcode, {
      params: { code: '6291001234567' },
      body: { ingredientId: w.beef },
    })
    await company.owner.call(api.linkBarcode, {
      params: { code: '6291001234567' },
      body: { ingredientId: w.onion },
    })
    const sheet = await company.owner.call(api.countSheet, { params: { id: first.id } })
    expect(sheet.lines.slice(0, 3).map((l) => l.ingredientId)).toEqual(order)
    // The newest answer for a code stands.
    expect(sheet.barcodes).toEqual([{ code: '6291001234567', ingredientId: w.onion }])

    // Counted 9 kg ten minutes ago; 100 g was sold five minutes ago and the entry arrives only now.
    const held = (await row(company, w.beef)).onHandQty
    t.clock.advance({ minutes: 5 })
    await send(company, sold(w.menu.items.margherita))
    t.clock.advance({ minutes: 5 })
    const place = sheet.lines.find((l) => l.ingredientId === w.beef)?.placeId ?? ''
    await company.owner.call(api.countLine, {
      params: { id: first.id },
      body: { ingredientId: w.beef, placeId: place, qty: held, ageSeconds: 600 },
    })
    const review = await company.owner.call(api.reviewCount, { params: { id: first.id } })
    expect(review.lines).toMatchObject([{ ingredientId: w.beef, expectedQty: held, differenceQty: 0 }])
    await company.owner.call(api.closeCount, { params: { id: first.id }, body: { action: 'cancel' } })
  })

  it('counts blind, values the difference once it is approved, and only once', async () => {
    const cook = await t.person(w.company, 'kitchen')
    const { id } = await cook.call(api.startCount, { body: { kind: 'full' } })
    await expect(cook.call(api.startCount, { body: { kind: 'full' } })).rejects.toMatchObject({
      code: 'count_open',
    })
    const sheet = await cook.call(api.countSheet, { params: { id } })
    expect(sheet.lines[0]).not.toHaveProperty('expectedQty')
    const beef = sheet.lines.find((l) => l.ingredientId === w.beef) ?? expect.fail('beef missing')
    await cook.call(api.countLine, {
      params: { id },
      body: { ingredientId: w.beef, placeId: beef.placeId, qty: 9_000_000 },
    })
    // A sale after the shelf was counted must not be read as a loss.
    await send(w.company, sold(w.menu.items.margherita))
    await cook.call(api.submitCount, { params: { id } })
    await expect(
      cook.call(api.countLine, {
        params: { id },
        body: { ingredientId: w.beef, placeId: beef.placeId, qty: 1 },
      }),
    ).rejects.toMatchObject({ code: 'count_closed' })
    await expect(
      cook.call(api.closeCount, { params: { id }, body: { action: 'approve' } }),
    ).rejects.toMatchObject({ status: 403 })
    const review = await w.company.owner.call(api.reviewCount, { params: { id } })
    expect(review.lines).toMatchObject([{ differenceQty: -1_000_000, differenceFils: -4_000 }])
    await w.company.owner.call(api.closeCount, { params: { id }, body: { action: 'approve' } })
    await expect(
      w.company.owner.call(api.closeCount, { params: { id }, body: { action: 'approve' } }),
    ).rejects.toMatchObject({
      code: 'count_closed',
    })
    expect((await row(w.company, w.beef)).onHandQty).toBe(9_000_000 - 100_000)
    const variance = await w.company.owner.call(api.variance, {
      query: { from: '2027-01-01', to: '2027-01-01' },
    })
    expect(variance.rows[0]).toMatchObject({ ingredientId: w.beef, differenceFils: -4_000, soldQty: 100_000 })
    expect(variance.missingFils).toBe(4_000)
  })

  it('takes a staff meal out of stock at its cost, apart from sales and waste', async () => {
    const owner = w.company.owner
    const before = (await row(w.company, w.beef)).onHandQty
    await owner.call(api.recordUsage, {
      body: { kind: 'staff_meal', menuItemId: w.menu.items.margherita, qty: 2_000 },
    })
    // Two pizzas' worth of what one takes.
    expect((await row(w.company, w.beef)).onHandQty).toBe(before - 200_000)
    const [meal] = (await owner.call(api.log)).filter((entry) => entry.kind === 'staff_meal')
    expect(meal?.valueFils).toBeGreaterThan(0)
  })

  it('records waste of a dish and a batch of sauce', async () => {
    const owner = w.company.owner
    await owner.call(api.recordUsage, {
      body: { kind: 'waste', menuItemId: w.menu.items.margherita, qty: 1_000, reason: 'dropped' },
    })
    expect((await row(w.company, w.beef)).onHandQty).toBe(9_900_000)
    await expect(
      owner.call(api.produce, { body: { ingredientId: w.sauce, plannedQty: 2_000_000 } }),
    ).rejects.toMatchObject({ code: 'not_stocked' })
    await owner.call(api.saveIngredient, {
      params: { id: w.sauce },
      body: {
        name: 'Pizza sauce',
        category: 'other',
        baseUnit: 'g',
        kind: 'prepared',
        stocked: true,
        shelfLifeDays: 3,
      },
    })
    await owner.call(api.produce, {
      body: { ingredientId: w.sauce, plannedQty: 2_000_000, actualQty: 1_800_000 },
    })
    expect((await row(w.company, w.sauce)).onHandQty).toBe(1_800_000)
    expect((await row(w.company, w.sauce)).nextExpiry).toBe('2027-01-04')
    const tomatoBefore = (await row(w.company, w.tomato)).onHandQty
    await send(w.company, sold(w.menu.items.margherita))
    expect((await row(w.company, w.sauce)).onHandQty).toBe(1_720_000)
    expect((await row(w.company, w.tomato)).onHandQty).toBe(tomatoBefore)
    const changes = await events(w.company, 'stock.value_changed')
    expect(changes.map((c) => `${c.kind} ${c.valueFils}`).sort()).toEqual(['production -200', 'waste -860'])
    expect((await owner.call(api.log))[0]).toMatchObject({ kind: 'production', qty: 1_800_000 })
  })

  it('sends stock to another branch and books what arrived', async () => {
    const owner = w.company.owner
    const other = await owner.call(identityApi.createBranch, {
      body: { name: 'Central kitchen', emirate: 'DXB', venueTypes: ['cloud_kitchen'] },
    })
    const { id } = await owner.call(api.createTransfer, {
      branchId: other.id,
      body: {
        direction: 'request',
        otherBranchId: w.company.branchId,
        lines: [{ ingredientId: w.beef, qty: 2_000_000 }],
      },
    })
    await expect(
      owner.call(api.moveTransfer, {
        branchId: other.id,
        params: { id },
        body: { action: 'send', lines: [{ ingredientId: w.beef, qty: 2_000_000 }] },
      }),
    ).rejects.toMatchObject({ code: 'transfer_state' })
    await owner.call(api.moveTransfer, {
      params: { id },
      body: { action: 'send', lines: [{ ingredientId: w.beef, qty: 2_000_000 }] },
    })
    await owner.call(api.moveTransfer, {
      branchId: other.id,
      params: { id },
      body: { action: 'receive', lines: [{ ingredientId: w.beef, qty: 1_900_000 }] },
    })
    await expect(
      owner.call(api.moveTransfer, { branchId: other.id, params: { id }, body: { action: 'receive' } }),
    ).rejects.toMatchObject({ code: 'transfer_state' })
    expect((await row(w.company, w.beef)).onHandQty).toBe(8_000_000)
    const there = await owner.call(api.list, { branchId: other.id })
    expect(there.find((r) => r.id === w.beef)?.onHandQty).toBe(1_900_000)
    const values = (await events(w.company, 'stock.value_changed')).map((e) => Number(e.valueFils))
    expect(values.sort((a, b) => a - b)).toEqual([-8_000, 7_600])
  })

  it('keeps the reason and pictures of goods a branch refuses, and tells the sender', async () => {
    const { owner } = w.company
    const other = await owner.call(identityApi.createBranch, {
      body: { name: 'Marina', emirate: 'DXB', venueTypes: ['restaurant'] },
    })
    const there = new Client(t.app, { ...w.company, token: owner.token, branchId: other.id })
    const { id } = await owner.call(api.createTransfer, {
      body: { direction: 'send', otherBranchId: other.id, lines: [{ ingredientId: w.beef, qty: 2_000_000 }] },
    })
    await there.call(api.moveTransfer, {
      params: { id },
      body: { action: 'cancel', reason: 'Warm and smells', photoFileIds: [] },
    })
    await t.drainEvents()
    const [transfer] = await owner.call(api.transfers)
    expect(transfer).toMatchObject({ status: 'cancelled', refusal: { reason: 'Warm and smells' } })
    expect((await row(w.company, w.beef)).onHandQty).toBe(10_000_000)
    const told = await owner.call(identityApi.listNotifications, { query: {} })
    expect(told.items.filter((n) => n.kind === 'stock.transfer_refused')).toMatchObject([
      { params: { branch: 'Marina', reason: 'Warm and smells' } },
    ])
  })

  it('moves stock between the store rooms of a branch without changing what there is', async () => {
    const { owner } = w.company
    const [store] = await owner.call(api.places)
    const cold = await owner.call(api.savePlace, {
      params: { id: crypto.randomUUID() },
      body: { name: 'Cold room' },
    })
    const move = (qty: number) =>
      owner.call(api.movePlace, {
        body: { ingredientId: w.beef, fromPlaceId: store?.id ?? '', toPlaceId: cold.id, qty },
      })
    await expect(move(11_000_000)).rejects.toMatchObject({ code: 'not_enough_there' })
    await move(4_000_000)
    const detail = await owner.call(api.detail, { params: { id: w.beef } })
    expect(detail.ingredient.onHandQty).toBe(10_000_000)
    expect(Object.fromEntries(detail.places.map((p) => [p.placeId, p.qty]))).toEqual({
      [store?.id ?? '']: 6_000_000,
      [cold.id]: 4_000_000,
    })
  })

  it('tells the allergens of a dish from its recipe, also what is inside prepared items', async () => {
    const flour = await ingredient(w.company, {
      name: 'Flour',
      category: 'dry',
      baseUnit: 'g',
      allergens: ['gluten'],
    })
    await recipe(w.company, 'prep', w.sauce, { outputQty: 1_000_000, lines: [line(flour, 100_000)] })
    const { margherita, latte } = w.menu.items
    const found = await t.as(w.company, (ctx) => allergensOf(ctx, [margherita ?? '', latte ?? '']))
    // The latte has no recipe: nothing is known, so it is not listed.
    expect([...found]).toEqual([[margherita, ['gluten', 'milk']]])
    // The menu marks gluten and milk. Once somebody puts nuts in the sauce, the owner is shown what guests are not told.
    const unmarked = async () =>
      (await w.company.owner.call(api.dishes)).find((d) => d.menuItemId === margherita)?.unmarkedAllergens
    expect(await unmarked()).toEqual([])
    const nuts = await ingredient(w.company, {
      name: 'Cashew cream',
      category: 'dry',
      baseUnit: 'g',
      allergens: ['tree_nuts'],
    })
    await recipe(w.company, 'prep', w.sauce, {
      outputQty: 1_000_000,
      lines: [line(flour, 100_000), line(nuts, 50_000)],
    })
    expect(await unmarked()).toEqual(['tree_nuts'])
  })

  it('imports ingredients with opening stock only once', async () => {
    const rows = [
      {
        name: 'Flour',
        category: 'dry' as const,
        unit: 'kg' as const,
        openingQty: 25,
        openingPrice: 3.5,
        reorderLevel: 5,
      },
    ]
    expect(await w.company.owner.call(api.importRows, { body: { rows } })).toEqual({
      created: 1,
      updated: 0,
      opened: 1,
    })
    expect(await w.company.owner.call(api.importRows, { body: { rows } })).toEqual({
      created: 0,
      updated: 1,
      opened: 0,
    })
    const flour = (await w.company.owner.call(api.list)).find((r) => r.name === 'Flour')
    expect(flour).toMatchObject({
      onHandQty: 25_000_000,
      reorderQty: 5_000_000,
      valueFils: 8_750,
      unitCostMicro: 3_500,
    })
  })
})

describe('a bill dearer than the last three', () => {
  it('is warned about before and after saving, with the dishes that pass the cost target', async () => {
    const company = w.company
    const saffron = await ingredient(company, { name: 'Saffron', category: 'dry', baseUnit: 'g' })
    const dish = w.menu.items.latte // AED 20.00 with VAT, so AED 19.05 without.
    await recipe(company, 'item', dish, { lines: [line(saffron, 10_000)] })
    // Three bills at AED 400 a kilogram: 10 g cost AED 4.00, 21% of the price.
    for (const number of ['S1', 'S2', 'S3']) await bill(w, number, [[saffron, 1_000_000, 40_000]])
    await t.drainEvents()
    const ask = (netFils: number) =>
      company.owner.call(api.priceCheck, { params: { id: saffron }, query: { qty: 1_000_000, netFils } })
    // 8% more is within the ten allowed.
    expect(await ask(43_200)).toMatchObject({ riseBp: 800, dearer: false, dishes: [] })
    // Double: 10 g now cost AED 8.00, 42% of the price, over the 30% target.
    expect(await ask(80_000)).toMatchObject({
      usualUnitCostMicro: 400_000,
      riseBp: 10_000,
      dearer: true,
      dishes: [{ menuItemId: dish, costBp: 4_199, wasCostBp: 2_100 }],
    })

    await bill(w, 'S4', [[saffron, 1_000_000, 80_000]])
    await t.drainEvents()
    const told = await t.as(company, (ctx) =>
      ctx.tx
        .selectFrom('platform.notification')
        .select(['kind', 'params'])
        .where('kind', '=', 'stock.bill_dearer_dishes')
        .execute(),
    )
    expect(told).toMatchObject([{ params: { name: 'Saffron', percent: 100, count: 1, dishes: 'Latte' } }])
  })
})

describe('recipe changes that start on a day', () => {
  it('keeps selling by the old one until then, lists them all, and never changes the past', async () => {
    const company = w.company
    const mint = await ingredient(company, { name: 'Mint', category: 'vegetables', baseUnit: 'g' })
    const dish = w.menu.items.lunch
    const save = (qty: number, effectiveFrom?: string) =>
      recipe(company, 'item', dish, { lines: [line(mint, qty)], ...(effectiveFrom ? { effectiveFrom } : {}) })
    const now = () => company.owner.call(api.recipe, { params: { kind: 'item', id: dish } })
    await save(10_000)
    await expect(save(1_000, '2026-12-31')).rejects.toMatchObject({ code: 'recipe_past' })
    await save(30_000, '2027-01-03')
    await save(20_000)
    // The newest saved for today is in use; the one for the 3rd waits.
    let detail = await now()
    expect(detail.lines).toMatchObject([{ qty: 20_000 }])
    expect(detail.versions.map((v) => [v.version, v.status, v.effectiveFrom])).toEqual([
      [3, 'current', '2027-01-01'],
      [2, 'scheduled', '2027-01-03'],
      [1, 'old', '2027-01-01'],
    ])
    t.clock.advance({ days: 2 })
    detail = await now()
    expect(detail.version).toBe(2)
    expect(detail.lines).toMatchObject([{ qty: 30_000 }])
    t.clock.advance({ days: -2 })

    // Called off before its day, it never applies and is not listed; what is saved today stays.
    const withdraw = (effectiveFrom: string) =>
      company.owner.call(api.withdrawRecipe, {
        params: { kind: 'item', id: dish },
        body: { effectiveFrom },
      })
    detail = await withdraw('2027-01-03')
    expect(detail.versions.map((v) => v.version)).toEqual([3, 1])
    await expect(withdraw('2027-01-03')).rejects.toMatchObject({ code: 'recipe_no_change' })
    await expect(withdraw('2027-01-01')).rejects.toMatchObject({ code: 'recipe_no_change' })
    t.clock.advance({ days: 2 })
    expect((await now()).lines).toMatchObject([{ qty: 20_000 }])
    t.clock.advance({ days: -2 })
  })
})

describe('non-food stock', () => {
  it('keeps plates and uniforms, and takes out what breaks', async () => {
    const company = await t.company()
    const plates = await ingredient(company, { name: 'Dinner plate', category: 'smallware', baseUnit: 'pc' })
    await ingredient(company, { name: 'Apron', category: 'uniform', baseUnit: 'pc' })
    await company.owner.call(api.recordUsage, {
      body: { kind: 'waste', ingredientId: plates, qty: 3_000, reason: 'broken', note: 'Tray fell' },
    })
    // Nothing was bought in yet, so the shelf goes below nothing by what broke, and a count will show it.
    expect((await row(company, plates)).onHandQty).toBe(-3_000)
    const [entry] = await company.owner.call(api.log)
    expect(entry).toMatchObject({ name: 'Dinner plate', reason: 'broken', qty: 3_000, baseUnit: 'pc' })
  })
})

describe('what may go below zero', () => {
  const waste = (qty: number) =>
    w.company.owner.call(api.recordUsage, {
      body: { kind: 'waste', ingredientId: w.beef, qty, reason: 'spoiled' },
    })

  it('allows it unless the company says otherwise, and never stops a sale', async () => {
    // 10 kg are on the shelf.
    await waste(11_000_000)
    await w.company.owner.call(api.saveCosting, {
      body: {
        method: { kind: 'last_bill' },
        targetCostBp: 3_000,
        alertRiseBp: 500,
        belowZero: 'refuse',
      },
    })
    await expect(waste(1_000)).rejects.toMatchObject({ code: 'below_zero' })
    await send(w.company, sold(w.menu.items.margherita))
    expect((await row(w.company, w.beef)).onHandQty).toBe(-1_100_000)
  })
})

describe('a bill entered late', () => {
  const dishCost = async () => {
    const report = await w.company.owner.call(api.menuEngineering, {
      query: { from: '2027-01-01', to: '2027-01-05' },
    })
    return report.rows.find((i) => i.menuItemId === w.menu.items.margherita)?.costFils
  }
  const lateBill = async (date: string, netFils: number) => {
    await w.company.owner.call(buy.postBill, {
      body: {
        supplierId: w.supplier,
        number: `L-${date}-${netFils}`,
        date,
        lines: [
          {
            account: 'stock',
            description: 'beef',
            ingredientId: w.beef,
            qty: 1_000_000,
            netFils,
            vatFils: 0,
          },
        ],
      },
    })
    await t.drainEvents()
  }

  it('works out again what dishes sold since its date cost, once', async () => {
    await w.company.owner.call(api.saveCosting, {
      body: { method: { kind: 'last_bill' }, targetCostBp: 3_000, alertRiseBp: 500 },
    })
    await send(w.company, sold(w.menu.items.margherita))
    const before = (await dishCost()) ?? 0
    t.clock.advance({ days: 2 })
    // Dated before the sale: 100 g of beef went up from AED 4.00 to 6.00 for it.
    await lateBill('2027-01-01', 6_000)
    expect(await dishCost()).toBe(before + 200)
  })

  it('leaves sales alone when a newer bill already says what things cost', async () => {
    await bill(w, 'Z-2', [[w.beef, 1_000_000, 4_000]])
    await send(w.company, sold(w.menu.items.margherita))
    const before = await dishCost()
    t.clock.advance({ days: 2 })
    await lateBill('2026-12-20', 9_000)
    expect(await dishCost()).toBe(before)
  })
})

describe('an open bottle', () => {
  it('can be weighed once both weights are given', async () => {
    const gin = (body: object) =>
      w.company.owner.call(api.saveIngredient, {
        params: { id: crypto.randomUUID() },
        body: { name: 'Gin', category: 'alcohol', baseUnit: 'ml', bottleQty: 700_000, ...body } as never,
      })
    await expect(gin({ bottleFullG: 1_200 })).rejects.toMatchObject({ code: 'bottle_weights' })
    await expect(gin({ bottleFullG: 400, bottleTareG: 500 })).rejects.toMatchObject({
      code: 'bottle_weights',
    })
    await expect(gin({ bottleFullG: 1_200, bottleTareG: 500 })).resolves.toMatchObject({
      bottleFullG: 1_200,
      bottleTareG: 500,
    })
  })
})

describe("tonight's count", () => {
  it('asks only for what is used, what may not last the night first', async () => {
    // A pizza takes 100 g of beef; onions sit in plenty.
    await send(w.company, sold(w.menu.items.margherita))
    await w.company.owner.call(api.recordUsage, {
      body: { kind: 'waste', ingredientId: w.beef, qty: 9_800_000, reason: 'spoiled' },
    })
    const { id } = await w.company.owner.call(api.startCount, { body: { kind: 'tonight' } })
    const { lines } = await w.company.owner.call(api.countSheet, { params: { id } })
    const names = lines.map((l) => l.name)
    expect(names).toContain('Beef mince')
    // Nothing uses the box for a pizza eaten here.
    expect(names).not.toContain('Pizza box')
  })
})

describe('plates on the scale', () => {
  it('compares with the recipe, names the cook, and prices the difference over every plate sold', async () => {
    const cook = await t.person(w.company, 'kitchen')
    const choices = await cook.call(api.portionChoices)
    expect(choices.cooks.map((c) => c.id)).toContain(cook.userId)
    const weigh = (weighedQty: number) =>
      cook.call(api.recordPortionCheck, {
        body: {
          id: crypto.randomUUID(),
          menuItemId: w.menu.items.margherita,
          ingredientId: w.beef,
          weighedQty,
          cookId: cook.userId,
        },
      })
    // The recipe says 100 g of beef.
    expect(await weigh(130_000)).toEqual({ overQty: 30_000 })
    expect(await weigh(110_000)).toEqual({ overQty: 10_000 })
    await send(w.company, sold(w.menu.items.margherita, 10_000))
    const report = await w.company.owner.call(api.portionReport)
    expect(report.cooks).toMatchObject([{ cookId: cook.userId, checks: 2, overBp: 2_000 }])
    // 20 g over on ten plates at AED 40 a kilogram.
    expect(report.dishes).toMatchObject([{ ingredient: 'Beef mince', plates: 10, costFils: 800 }])
  })
})

describe('waste sent again after its answer was lost', () => {
  it('is booked once, and says what was recorded', async () => {
    const owner = w.company.owner
    const before = (await row(w.company, w.beef)).onHandQty
    const waste = {
      sendingKey: crypto.randomUUID(),
      kind: 'waste' as const,
      ingredientId: w.beef,
      qty: 500_000,
      reason: 'spoiled' as const,
    }
    expect((await owner.call(api.recordUsage, { body: waste })).already).toBeUndefined()
    const again = await owner.call(api.recordUsage, { body: waste })
    expect(again.already).toMatchObject({ name: 'Beef mince', qty: 500_000, baseUnit: 'g' })
    expect((await row(w.company, w.beef)).onHandQty).toBe(before - 500_000)
    expect((await owner.call(api.log)).filter((e) => e.kind === 'waste')).toHaveLength(1)
  })
})

describe('an equal record whose answer this screen never saw', () => {
  const waste = (extra: object = {}) => ({
    sendingKey: crypto.randomUUID(),
    kind: 'waste' as const,
    ingredientId: w.beef,
    qty: 500_000,
    reason: 'spoiled' as const,
    ...extra,
  })
  const count = async () => (await w.company.owner.call(api.log)).length

  it('is asked about, with when and by whom, and saved only when said to be another', async () => {
    const owner = w.company.owner
    const first = waste()
    await owner.call(api.recordUsage, { body: first })
    const anew = waste()
    await expect(owner.call(api.recordUsage, { body: anew })).rejects.toMatchObject({
      code: 'saved_lately',
      details: { key: first.sendingKey, by: expect.any(String), at: expect.any(String) },
    })
    expect(await count()).toBe(1)
    await owner.call(api.recordUsage, { body: { ...anew, another: true } })
    expect(await count()).toBe(2)
  })

  it('is not asked about when the screen saw its answer, or when something else is recorded', async () => {
    const owner = w.company.owner
    const first = waste()
    await owner.call(api.recordUsage, { body: first })
    await owner.call(api.recordUsage, { body: waste({ seenKeys: [first.sendingKey] }) })
    await owner.call(api.recordUsage, { body: waste({ qty: 400_000 }) })
    expect(await count()).toBe(3)
  })
})

describe('a transfer that arrives short', () => {
  it('leaves nothing on the way: what is missing is a stock difference', async () => {
    const owner = w.company.owner
    const other = await owner.call(identityApi.createBranch, {
      body: { name: 'Second', emirate: 'DXB', venueTypes: ['restaurant'] },
    })
    const there = new Client(t.app, {
      token: owner.token as string,
      branchId: other.id,
      companyId: w.company.companyId,
    })
    await owner.call(api.createTransfer, {
      body: { direction: 'send', otherBranchId: other.id, lines: [{ ingredientId: w.beef, qty: 2_000_000 }] },
    })
    const [sent] = await there.call(api.transfers)
    await there.call(api.moveTransfer, {
      params: { id: sent?.id ?? '' },
      body: {
        action: 'receive',
        lines: [{ ingredientId: w.beef, qty: 1_500_000 }],
        reason: 'A box is missing',
      },
    })
    await t.drainEvents()
    const held = (key: string) =>
      t.as(w.company, async ({ tx }) => {
        const rows = await tx
          .selectFrom('ledger.line as l')
          .innerJoin('ledger.account as a', 'a.id', 'l.accountId')
          .select(['l.debitFils', 'l.creditFils'])
          .where('a.key', '=', key)
          .execute()
        return rows.reduce((s, r) => s + r.debitFils - r.creditFils, 0)
      })
    expect(await held('stock_transit')).toBe(0)
    // 500 g at AED 40 a kilo.
    expect(await held('stock_differences')).toBe(2_000)
  })
})
