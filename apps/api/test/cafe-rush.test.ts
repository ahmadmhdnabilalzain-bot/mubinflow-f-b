import { cafeApi, catalogApi, guestsApi, orderingApi, paymentsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from './harness.ts'
import { seedMenu } from './menu-fixture.ts'
import { books, giveTrn } from './payments-fixture.ts'

// A café's morning rush: sixty orders in half an hour, with sizes, milk, an extra shot, names on the cups and a stamp
// card, through the till to the books.

const id = () => crypto.randomUUID()
const ORDERS = 60
let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

describe('a café at eight in the morning', () => {
  it('keeps every cup, name, stamp and fil in sixty orders', async () => {
    const company = await t.company({ venueTypes: ['cafe'] })
    const menu = await seedMenu(t, company)
    await giveTrn(company)
    const owner = company.owner
    const latte = menu.items.latte

    // Size and an extra shot beside the milk the menu already asks.
    const group = async (name: string, min: number, options: [string, number][]) => {
      const groupId = id()
      const ids = options.map(() => id())
      await owner.call(catalogApi.saveGroup, {
        params: { id: groupId },
        body: {
          kind: min ? 'size' : 'extra',
          name,
          min,
          max: 1,
          options: options.map(([option, priceFils], i) => ({
            id: ids[i] as string,
            name: option,
            priceFils,
            isDefault: min > 0 && i === 0,
            maxQty: 1,
            addsAllergens: [],
            removesAllergens: [],
            removesTag: null,
            calories: null,
          })),
        },
      })
      return ids as string[]
    }
    const [regular, large] = await group('Cup size', 1, [
      ['Regular cup', 0],
      ['Large cup', 500],
    ])
    const [shot] = await group('Shots', 0, [['Extra shot', 400]])
    await t.as(company, async (ctx) => {
      for (const option of [regular, shot]) {
        const row = await ctx.tx
          .selectFrom('catalog.option')
          .select('groupId')
          .where('id', '=', option as string)
          .executeTakeFirstOrThrow()
        await ctx.tx
          .insertInto('catalog.itemOptionGroup')
          .values({
            id: ctx.newId(),
            companyId: ctx.companyId,
            itemId: latte,
            groupId: row.groupId,
            position: 5,
          })
          .execute()
      }
    })

    await owner.call(guestsApi.saveLoyaltySettings, {
      body: { pointsPerAed: 0, pointValueFils: 5, expiryMonths: 12, birthdayPoints: 0, tiers: [] },
    })
    await owner.call(guestsApi.saveReward, {
      params: { id: id() },
      body: {
        name: 'Tenth coffee free',
        paysWith: 'stamps',
        cost: 9,
        gives: 'item',
        menuItemIds: [latte],
        valueFils: 2_000,
      },
    })
    const guest = await owner.call(guestsApi.create, { body: { name: 'Hessa', phones: ['0505550001'] } })

    await owner.call(paymentsApi.openShift, { body: { drawer: 'Counter', floatFils: 20_000 } })
    const names: string[] = []
    let total = 0
    let cups = 0
    const started = Date.now()
    for (let n = 0; n < ORDERS; n++) {
      const name = `Guest ${n + 1}`
      names.push(name)
      const order = await owner.call(orderingApi.openOrder, { body: { channel: 'counter' } })
      const path = { params: { id: order.id } }
      // Every sixth order is the regular.
      if (n % 6 === 0) await owner.call(orderingApi.attachGuest, { ...path, body: { guestId: guest.id } })
      await owner.call(orderingApi.updateOrder, { ...path, body: { customerName: name } })
      const drinks = 1 + (n % 3)
      cups += drinks
      const oat = n % 2 === 0
      const full = await owner.call(orderingApi.addLines, {
        ...path,
        body: {
          send: true,
          lines: [
            {
              menuItemId: latte,
              qty: drinks * 1_000,
              options: [
                { optionId: n % 4 === 0 ? (large as string) : (regular as string), qty: 1 },
                { optionId: (oat ? menu.options.Oat : menu.options['Full fat']) as string, qty: 1 },
                ...(n % 5 === 0 ? [{ optionId: shot as string, qty: 1 }] : []),
              ],
            },
          ],
        },
      })
      const check = full.checks[0]?.id as string
      const due = (await owner.call(paymentsApi.check, { params: { id: check } })).cashDueFils
      total += due
      await owner.call(paymentsApi.pay, {
        params: { id: check },
        body: { paymentId: id(), method: 'cash', amountFils: due },
      })
      // Half a minute between guests.
      t.clock.advance({ seconds: 30 })
    }
    await t.drainEvents()
    const took = (Date.now() - started) / 1_000

    const queue = await owner.call(cafeApi.cups)
    expect(queue).toHaveLength(cups)
    expect([...new Set(queue.map((c) => c.name))]).toEqual(names)
    expect(queue[0]).toMatchObject({ name: 'Guest 1', index: 1, of: 1 })
    expect(queue[0]?.options).toContain('Large cup')
    expect(queue[0]?.options).toContain('Oat')
    expect(queue[0]?.options).toContain('Extra shot')

    // Ten visits by the regular, each with its drinks: a stamp for every coffee, and the free one earned.
    const regularDrinks = Array.from({ length: ORDERS }, (_, n) => (n % 6 === 0 ? 1 + (n % 3) : 0)).reduce(
      (a, b) => a + b,
    )
    const card = await t.as(company, async (ctx) => {
      const { loyaltyFor } = await import('../src/modules/guests/index.ts')
      return loyaltyFor(ctx, guest.id)
    })
    expect(card?.stamps[0]).toMatchObject({ have: regularDrinks, need: 9 })

    const b = await books(company, '2027-01-01')
    expect(Object.values(b).reduce((s, x) => s + x, 0)).toBe(0)
    expect(b['Cash in the tills']).toBe(total + 20_000)
    // Sixty orders must take far less than the half hour they arrive in, also on one slow machine.
    expect(took).toBeLessThan(120)
    process.stdout.write(`café rush: ${ORDERS} orders, ${cups} cups, ${took.toFixed(1)} s\n`)
  }, 180_000)
})
