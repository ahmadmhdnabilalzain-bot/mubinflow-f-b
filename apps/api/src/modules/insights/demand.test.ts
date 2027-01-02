import {
  cateringApi,
  floorApi,
  insightsApi,
  paymentsApi,
  reservationsApi,
  stockApi,
} from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { seedMenu } from '../../../test/menu-fixture.ts'
import { counterOrder, giveTrn } from '../../../test/payments-fixture.ts'

const id = () => crypto.randomUUID()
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

  it('is not shown to a waiter', async () => {
    const waiter = await t.person(co, 'waiter', { branchId: co.branchId })
    await expect(waiter.call(insightsApi.demand, { query: {} })).rejects.toMatchObject({ code: 'forbidden' })
  })
})
