import { stockApi as api, purchasingApi as buy, identityApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { Client } from '../../../test/harness.ts'
import { createTwoServers, until } from '../../../test/two-servers.ts'
import { moveJoinedStock } from './application/decisions.ts'

/** What was changed on both servers while they were apart, and two ingredients that turn out to be one. */

let servers: Awaited<ReturnType<typeof createTwoServers>>
let venue: Client
const tomato = newId()
const supplierId = newId()
const KILO = 1_000_000

beforeAll(async () => {
  servers = await createTwoServers()
  const { owner } = servers.company
  await owner.call(buy.saveSupplier, { params: { id: supplierId }, body: { name: 'Green Farm' } })
  await owner.call(api.saveIngredient, {
    params: { id: tomato },
    body: { name: 'Tomato', category: 'vegetables', baseUnit: 'g' },
  })
  await owner.call(api.saveRecipe, {
    params: { kind: 'item', id: servers.menu.items.margherita },
    body: { outputQty: 1_000, lines: [{ ingredientId: tomato, qty: 100_000 }] },
  })
  await servers.cloud.drainEvents()
  await servers.connect()
  const login = await servers.venue.anonymous().call(identityApi.login, {
    body: { email: 'owner1@example.com', password: 'correct horse battery' },
  })
  if (login.next !== 'done') throw new Error('Sign-in did not finish')
  venue = new Client(servers.venue.app, { token: login.token, branchId: servers.company.branchId })
}, 60_000)
afterAll(() => servers.close())

const owner = () => servers.company.owner
const open = () => owner().call(api.decisions)
const recipeAt = async (who: Client) =>
  (await who.call(api.recipe, { params: { kind: 'item', id: servers.menu.items.margherita } })).lines[0]?.qty

it('asks the owner when a recipe and an ingredient were changed on both sides, and does what is chosen', async () => {
  expect(await open()).toEqual({ recipes: [], ingredients: [], doubles: [] })
  await servers.unplug()
  const change = (who: Client, qty: number, allergens: ('celery' | 'mustard')[]) =>
    Promise.all([
      who.call(api.saveRecipe, {
        params: { kind: 'item', id: servers.menu.items.margherita },
        body: { outputQty: 1_000, lines: [{ ingredientId: tomato, qty }] },
      }),
      who.call(api.saveIngredient, {
        params: { id: tomato },
        body: { name: 'Tomato', category: 'vegetables', baseUnit: 'g', allergens },
      }),
    ])
  await change(owner(), 120_000, ['mustard'])
  servers.venue.clock.advance({ minutes: 5 })
  await change(venue, 90_000, ['celery'])
  servers.cable.plugIn()
  await servers.settled()
  await until('the cloud to see both clashes', async () => {
    const now = await open()
    return now.recipes.length === 1 && now.ingredients.length === 1
  })
  const [recipe] = (await open()).recipes
  const inUse = recipe?.inUse.lines[0]?.qty
  const other = recipe?.other.lines[0]?.qty
  expect([inUse, other].sort()).toEqual([120_000, 90_000].sort())
  // The rows that arrived make the server ask. Its job of this quarter of an hour may have run before the clash.
  await servers.cloud.drainEvents()
  const told = await owner().call(identityApi.listNotifications, { query: {} })
  expect(told.items.filter((n) => n.kind === 'stock.decide').length).toBeGreaterThanOrEqual(1)

  await owner().call(api.decideRecipe, {
    body: {
      kind: 'item',
      targetId: servers.menu.items.margherita,
      version: recipe?.version ?? 0,
      use: 'other',
    },
  })
  expect(await recipeAt(owner())).toBe(other)
  await until('the venue to cook the chosen recipe', async () => (await recipeAt(venue)) === other)
  const [clash] = (await open()).ingredients
  const chosen = clash?.other.allergens
  await owner().call(api.decideIngredient, { body: { id: clash?.id ?? '', use: 'other' } })
  await until('the venue to have the chosen allergens', async () => {
    const row = (await venue.call(api.list)).find((r) => r.id === tomato)
    return JSON.stringify(row?.allergens) === JSON.stringify(chosen)
  })
  expect(await open()).toMatchObject({ recipes: [], ingredients: [] })
}, 60_000)

it('joins two ingredients added on both sides, moving stock, price lists and recipes', async () => {
  const cloudRice = newId()
  const venueRice = newId()
  const rice = (who: Client, id: string, extra: object = {}) =>
    who.call(api.saveIngredient, {
      params: { id },
      body: { name: 'Rice', category: 'dry', baseUnit: 'g', ...extra },
    })
  await servers.unplug()
  await rice(owner(), cloudRice)
  await rice(venue, venueRice, { allergens: ['sesame'] })
  await venue.call(api.importRows, {
    body: { rows: [{ name: 'Rice', unit: 'kg', openingQty: 8, openingPrice: 5 }] },
  })
  servers.cable.plugIn()
  await servers.settled()
  await owner().call(buy.savePrice, {
    params: { id: supplierId },
    body: { ingredientId: venueRice, packName: 'Bag', packQty: 10 * KILO, priceFils: 5_000 },
  })
  await owner().call(api.saveRecipe, {
    params: { kind: 'item', id: servers.menu.items.latte },
    body: {
      outputQty: 1_000,
      lines: [
        { ingredientId: cloudRice, qty: 10_000 },
        { ingredientId: venueRice, qty: 5_000 },
      ],
    },
  })
  const [double] = (await open()).doubles
  expect(double?.ingredients.map((i) => i.id).sort()).toEqual([cloudRice, venueRice].sort())

  await owner().call(api.joinIngredients, { body: { keepId: cloudRice, otherId: venueRice } })
  await servers.cloud.drainEvents()
  expect((await open()).doubles).toEqual([])
  await until('the venue to move its rice to the keeper', async () => {
    const rows = await venue.call(api.list)
    const of = (id: string) => rows.find((r) => r.id === id)
    return of(cloudRice)?.onHandQty === 8 * KILO && of(venueRice) === undefined
  })
  const kept = (await owner().call(api.list)).find((r) => r.id === cloudRice)
  // The allergen of either stays, and what was paid for the other now prices the keeper.
  expect(kept).toMatchObject({ allergens: ['sesame'], unitCostMicro: 5_000 })
  const recipe = await owner().call(api.recipe, { params: { kind: 'item', id: servers.menu.items.latte } })
  expect(recipe.lines).toMatchObject([{ ingredientId: cloudRice, qty: 15_000 }])
  expect(await owner().call(buy.prices, { params: { id: supplierId } })).toContainEqual(
    expect.objectContaining({ ingredientId: cloudRice, priceFils: 5_000 }),
  )
  // Goods that still arrive under the old name are counted with the keeper.
  await venue.call(buy.receive, {
    body: {
      supplierId,
      lines: [{ ingredientId: venueRice, packName: 'kg', packQty: KILO, packs: 2_000, priceFils: 500 }],
    },
  })
  await until('the late delivery to be counted as rice', async () => {
    const rows = await venue.call(api.list)
    return rows.find((r) => r.id === cloudRice)?.onHandQty === 10 * KILO
  })
}, 60_000)

it('moves joined stock once, also when the news arrives twice at the same moment', async () => {
  const keep = newId()
  const other = newId()
  for (const [id, name] of [
    [keep, 'Sugar'],
    [other, 'Caster sugar'],
  ] as const) {
    await owner().call(api.saveIngredient, { params: { id }, body: { name, category: 'dry', baseUnit: 'g' } })
  }
  await until('the venue to know both', async () => {
    const ids = (await venue.call(api.list)).map((r) => r.id)
    return ids.includes(keep) && ids.includes(other)
  })
  await venue.call(api.importRows, { body: { rows: [{ name: 'Caster sugar', unit: 'kg', openingQty: 4 }] } })
  await servers.settled()
  // Marked as joined on the venue by hand, then both handlers of the news run together.
  await servers.venue.as(servers.company, (ctx) =>
    ctx.tx.updateTable('stock.ingredient').set({ mergedInto: keep }).where('id', '=', other).execute(),
  )
  await Promise.all([
    servers.venue.as(servers.company, moveJoinedStock),
    servers.venue.as(servers.company, moveJoinedStock),
  ])
  const levels = await servers.venue.as(servers.company, (ctx) =>
    ctx.tx
      .selectFrom('stock.level')
      .select(['ingredientId', 'qty'])
      .where('ingredientId', 'in', [keep, other])
      .execute(),
  )
  const held = (id: string) => levels.filter((l) => l.ingredientId === id).reduce((s, l) => s + l.qty, 0)
  expect([held(keep), held(other)]).toEqual([4 * KILO, 0])
}, 60_000)
