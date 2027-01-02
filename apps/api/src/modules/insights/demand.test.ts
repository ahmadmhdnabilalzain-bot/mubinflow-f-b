import {
  catalogApi,
  cateringApi,
  floorApi,
  insightsApi,
  paymentsApi,
  purchasingApi,
  reservationsApi,
  stockApi,
} from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { seedMenu } from '../../../test/menu-fixture.ts'
import { counterOrder, giveTrn } from '../../../test/payments-fixture.ts'

const id = () => crypto.randomUUID()
const supplier = crypto.randomUUID()
const NEXT_FRIDAY = '2027-01-29'

let t: TestApp
let co: TestCompany
let menu: Awaited<ReturnType<typeof seedMenu>>

async function sellOn(day: string, pizzas: number) {
  t.clock.set(`${day}T09:00:00Z`)
  await co.owner
    .call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 10_000 } })
    .catch(() => null)
  const { checkId } = await counterOrder(co.owner, [
    { menuItemId: menu.items.margherita, qty: pizzas * 1_000 },
  ])
  const check = await co.owner.call(paymentsApi.check, { params: { id: checkId } })
  await co.owner.call(paymentsApi.pay, {
    params: { id: checkId },
    body: { paymentId: id(), method: 'cash', amountFils: check.cashDueFils },
  })
  await t.drainEvents()
}

const ask = (date: string) => co.owner.call(insightsApi.demand, { query: { date } })

beforeAll(async () => {
  t = await createTestApp()
  co = await t.company({ venueTypes: ['restaurant', 'catering'] })
  await giveTrn(co)
  menu = await seedMenu(t, co)
  await co.owner.call(floorApi.quickSetup, { body: { areas: [{ name: 'Hall', count: 30, seats: 8 }] } })
}, 120_000)
afterAll(() => t.close())

describe('dishes to expect', () => {
  it('says there is not enough yet instead of guessing from two Fridays', async () => {
    // 1 January is a public holiday, so it says nothing about an ordinary Friday.
    await sellOn('2027-01-01', 9)
    await sellOn('2027-01-08', 4)
    await sellOn('2027-01-15', 4)
    t.clock.set('2027-01-16T09:00:00Z')
    expect(await ask(NEXT_FRIDAY)).toMatchObject({ basedOn: [], needed: 3, dishes: [], miss: { bp: null } })
  })

  it('expects what the same weekday sold, says what that rests on and how far off it was', async () => {
    await sellOn('2027-01-22', 4)
    t.clock.set('2027-01-23T09:00:00Z')
    const day = await ask(NEXT_FRIDAY)
    expect(day.basedOn).toEqual(['2027-01-22', '2027-01-15', '2027-01-08'])
    expect(day.dishes).toEqual([
      expect.objectContaining({
        menuItemId: menu.items.margherita,
        parts: [0, 4_000, 0, 0],
        totalQty: 4_000,
      }),
    ])
    // One Friday could be judged only once there are four.
    expect(day.miss).toEqual({ days: 0, bp: null })
    await sellOn('2027-01-29', 5)
    t.clock.set('2027-01-30T09:00:00Z')
    expect((await ask('2027-02-05')).miss).toEqual({ days: 1, bp: 2_000 })
  })

  it('raises the figures for a full book and adds what catering events ordered', async () => {
    t.clock.set('2027-01-30T09:00:00Z')
    const plain = await ask('2027-02-05')
    for (let i = 0; i < 2; i++) {
      await co.owner.call(reservationsApi.book, {
        body: {
          date: '2027-02-05',
          time: '20:00',
          partySize: plain.usualGuests * 2,
          name: `Guest ${i}`,
          phone: `050123456${i}`,
        },
      })
    }
    const eventId = id()
    await co.owner.call(cateringApi.saveEvent, {
      params: { id: eventId },
      body: { title: 'Office lunch', clientName: 'Al Noor', day: '2027-02-05', guests: 20 },
    })
    await co.owner.call(cateringApi.addQuote, {
      params: { id: eventId },
      body: {
        id: id(),
        guests: 20,
        depositBp: 0,
        lines: [
          { id: id(), kind: 'per_head', name: 'Pizza', unitFils: 5_000, menuItemId: menu.items.margherita },
        ],
      },
    })
    // A quotation is not an order yet.
    expect((await ask('2027-02-05')).dishes[0]?.eventQty).toBe(0)
    await co.owner.call(cateringApi.accept, { params: { id: eventId }, body: { version: 1 } })
    const busy = await ask('2027-02-05')
    expect(busy.bookedGuests).toBe(plain.usualGuests * 4)
    expect(busy.bookingBp).toBe(30_000)
    expect(busy.dishes[0]).toMatchObject({
      eventQty: 20_000,
      totalQty: 20_000 + (plain.dishes[0]?.totalQty ?? 0) * 3,
    })
  })

  it('turns the expected dishes into what to fetch, what is short and who is missing', async () => {
    t.clock.set('2027-01-30T09:00:00Z')
    const flour = id()
    await co.owner.call(stockApi.saveIngredient, {
      params: { id: flour },
      body: { name: 'Pizza flour', category: 'dry', baseUnit: 'g' },
    })
    const before = await co.owner.call(insightsApi.prep, { query: { date: '2027-02-05' } })
    expect(before.lines).toEqual([])
    expect(before.withoutRecipe).toEqual([expect.objectContaining({ name: expect.any(String) })])
    await co.owner.call(stockApi.saveRecipe, {
      params: { kind: 'item', id: menu.items.margherita },
      body: { outputQty: 1_000, lines: [{ ingredientId: flour, qty: 250_000 }] },
    })
    const dishes = await ask('2027-02-05')
    const plan = await co.owner.call(insightsApi.prep, { query: { date: '2027-02-05' } })
    // 250 g for every portion expected, and none on the shelf.
    const need = (dishes.dishes[0]?.totalQty ?? 0) * 250
    expect(plan.lines).toEqual([
      expect.objectContaining({ ingredientId: flour, needQty: need, haveQty: 0, shortQty: need }),
    ])
    expect(plan.bookedGuests).toBe(dishes.bookedGuests)
    expect(plan.staff?.peakGuests).toBeGreaterThan(0)
  })

  it('works out what a dearer ingredient, a smaller portion or a new price would do', async () => {
    t.clock.set('2027-01-30T10:00:00Z')
    const whatIf = (query: object) => co.owner.call(insightsApi.whatIf, { query })
    const now = await whatIf({})
    // Five Fridays are not a week of trading.
    expect(now).toMatchObject({ tradingDays: 4, enough: false, needed: 7, total: { changeFils: 0 } })
    const pizza = now.dishes[0]
    expect(pizza).toMatchObject({ id: menu.items.margherita })
    const flour = now.ingredients.find((i) => i.name === 'Pizza flour')
    // Never bought: no cost is made up for it.
    expect(pizza).toMatchObject({ incomplete: true, costFils: 0 })
    await co.owner.call(purchasingApi.saveSupplier, {
      params: { id: supplier },
      body: { name: 'Gulf Foods' },
    })
    await co.owner.call(purchasingApi.postBill, {
      body: {
        supplierId: supplier,
        number: 'F-1',
        date: '2027-01-30',
        receiveNow: true,
        lines: [
          {
            account: 'stock',
            description: 'Flour',
            ingredientId: flour?.id as string,
            qty: 10_000_000,
            netFils: 4_000,
            vatFils: 0,
          },
        ],
      },
    })
    await t.drainEvents()
    // 250 g at 4 dirhams the kilogram is 100 fils a pizza.
    const dearer = await whatIf({ ingredientId: flour?.id, ingredientBp: 5_000 })
    expect(dearer.dishes[0]).toMatchObject({ costFils: 100, costIfFils: 150 })
    expect(dearer.total.changeFils).toBe(-50 * ((pizza?.qty ?? 0) / 1_000))
    const smaller = await whatIf({ portionId: menu.items.margherita, portionBp: -2_000 })
    expect(smaller.dishes[0]).toMatchObject({ costIfFils: 80 })
    const raised = await whatIf({ priceBp: 1_000 })
    expect(raised.total.changeFils).toBe(Math.round(raised.total.salesFils * 0.1))
    // Looking changes nothing.
    expect((await whatIf({})).dishes[0]).toMatchObject({ costFils: 100, costIfFils: 100 })
  })

  it('compares nobody while there is only one branch to judge', async () => {
    const found = await co.owner.call(insightsApi.branchCauses, {})
    expect(found).toMatchObject({ leaderId: null, needed: 7 })
    expect(found.branches).toEqual([expect.objectContaining({ tradingDays: 4, causes: [] })])
  })

  it('suggests a price, changes nothing until approved, and then leaves the dish alone', async () => {
    t.clock.set('2027-01-30T11:00:00Z')
    const list = () => co.owner.call(insightsApi.suggestedActions, {})
    // Four trading days are not enough to advise on.
    expect(await list()).toMatchObject({ enough: false, actions: [] })
    for (const day of ['2027-01-09', '2027-01-16', '2027-01-23']) await sellOn(day, 3)
    t.clock.set('2027-01-30T11:00:00Z')
    // A dish whose ingredients now take far more than the venue aims for.
    const recipe = (grams: number) =>
      co.owner.call(stockApi.saveRecipe, {
        params: { kind: 'item', id: menu.items.margherita },
        body: {
          outputQty: 1_000,
          lines: [{ ingredientId: flourId, qty: grams * 1_000 }],
        },
      })
    const flourId = (await co.owner.call(insightsApi.whatIf, { query: {} })).ingredients.find(
      (i) => i.name === 'Pizza flour',
    )?.id as string
    await recipe(5_000)
    const advised = await list()
    const [action] = advised.actions
    expect(action).toMatchObject({ kind: 'raise_price', menuItemId: menu.items.margherita, costFils: 2_000 })
    expect(action?.worthFils).toBeGreaterThan(0)
    const price = async () =>
      (await co.owner.call(catalogApi.getItem, { params: { id: menu.items.margherita } })).priceFils
    const before = await price()
    expect(before).toBe(action?.priceFils)
    await expect(
      co.owner.call(insightsApi.raisePrice, {
        body: { menuItemId: menu.items.margherita, priceFils: before * 3 },
      }),
    ).rejects.toMatchObject({ code: 'suggestion_changed' })
    await co.owner.call(insightsApi.raisePrice, {
      body: { menuItemId: menu.items.margherita, priceFils: action?.newPriceFils as number },
    })
    expect(await price()).toBe(action?.newPriceFils)
    expect((await list()).actions).toEqual([])
  })

  it('puts money on the bookings once enough guests have been counted', async () => {
    t.clock.set('2027-01-30T12:00:00Z')
    const early = await co.owner.call(insightsApi.forecast, { query: {} })
    // Counter sales here name no guests, so nothing says what one spends.
    expect(early.perGuestFils).toBeNull()
    const friday = early.days.find((d) => d.date === '2027-02-05')
    expect(friday).toMatchObject({ bookedValueFils: null })
    expect(friday?.bookedGuests).toBeGreaterThan(0)
    expect(friday?.eventsFils).toBeGreaterThan(0)
    await t.as(co, (ctx) => ctx.tx.updateTable('insights.sale').set({ covers: 10 }).execute())
    const later = await co.owner.call(insightsApi.forecast, { query: {} })
    const day = later.days.find((d) => d.date === '2027-02-05')
    expect(day?.bookedValueFils).toBe((day?.bookedGuests ?? 0) * (later.perGuestFils ?? 0))
    expect(later.perGuestFils).toBeGreaterThan(0)
  })

  it('is not shown to a waiter', async () => {
    const waiter = await t.person(co, 'waiter', { branchId: co.branchId })
    await expect(waiter.call(insightsApi.demand, { query: {} })).rejects.toMatchObject({ code: 'forbidden' })
  })
})
