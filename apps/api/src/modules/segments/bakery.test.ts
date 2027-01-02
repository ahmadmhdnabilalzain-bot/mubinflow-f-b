import { bakeryApi, identityApi, orderingApi, paymentsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { books, giveTrn } from '../../../test/payments-fixture.ts'

const id = () => crypto.randomUUID()
let t: TestApp
let co: TestCompany
let menu: SeededMenu
beforeAll(async () => {
  t = await createTestApp()
  co = await t.company({ venueTypes: ['bakery'] })
  menu = await seedMenu(t, co)
  await giveTrn(co)
})
afterAll(() => t.close())

const pay = async (checkId: string, extra: { depositId?: string } = {}) => {
  const view = await co.owner.call(paymentsApi.check, { params: { id: checkId } })
  if (extra.depositId) {
    const left = view.deposits.find((d) => d.id === extra.depositId)?.leftFils ?? 0
    await co.owner.call(paymentsApi.pay, {
      params: { id: checkId },
      body: { paymentId: id(), method: 'deposit', depositId: extra.depositId, amountFils: left },
    })
  }
  const due = (await co.owner.call(paymentsApi.check, { params: { id: checkId } })).cashDueFils
  return co.owner.call(paymentsApi.pay, {
    params: { id: checkId },
    body: { paymentId: id(), method: 'cash', amountFils: due },
  })
}

describe('an order for a later day', () => {
  it('takes a deposit, lists what to make and collects it down to the books', async () => {
    await co.owner.call(paymentsApi.openShift, { body: { drawer: 'Till', floatFils: 0 } })
    const cakeId = id()
    const paymentId = id()
    const input = {
      dueDay: '2027-01-03',
      name: 'Mariam',
      phone: '0501234567',
      lines: [{ menuItemId: menu.items.margherita, qty: 2_000 }],
      designNote: 'Happy birthday in gold',
      deposit: { paymentId, method: 'cash' as const, amountFils: 3_000 },
    }
    const taken = await co.owner.call(bakeryApi.takeOrder, { params: { id: cakeId }, body: input })
    expect(taken).toMatchObject({ number: 1, depositFils: 3_000, estimateFils: 9_000, status: 'ordered' })
    // Sent again after a lost answer: one order, one deposit.
    await co.owner.call(bakeryApi.takeOrder, { params: { id: cakeId }, body: input })
    await expect(
      co.owner.call(bakeryApi.takeOrder, {
        params: { id: cakeId },
        body: { ...input, deposit: { ...input.deposit, paymentId: id() } },
      }),
    ).rejects.toMatchObject({ code: 'deposit_taken' })
    const list = await co.owner.call(bakeryApi.production, { query: { day: '2027-01-03' } })
    expect(list).toMatchObject([{ qty: 2_000, notes: [{ orderNumber: 1, note: 'Happy birthday in gold' }] }])
    await co.owner.call(bakeryApi.setStatus, { params: { id: cakeId }, body: { status: 'ready' } })
    t.clock.set('2027-01-03T09:00:00Z')
    const { checkId } = await co.owner.call(bakeryApi.collect, { params: { id: cakeId } })
    expect((await co.owner.call(bakeryApi.collect, { params: { id: cakeId } })).checkId).toBe(checkId)
    await pay(checkId, { depositId: paymentId })
    await t.drainEvents()
    const [done] = await co.owner.call(bakeryApi.orders, { query: { which: 'past' } })
    expect(done?.status).toBe('collected')
    const b = await books(co, '2027-01-03')
    expect(b['Deposits held for guests'] ?? 0).toBe(0)
    expect(Object.values(b).reduce((s, x) => s + x, 0)).toBe(0)
    t.clock.set('2027-01-01T08:00:00Z')
  })

  it('refuses a day that is over and a change after it is made', async () => {
    const line = [{ menuItemId: menu.items.latte, qty: 1_000 }]
    await expect(
      co.owner.call(bakeryApi.takeOrder, {
        params: { id: id() },
        body: { dueDay: '2026-12-30', name: 'A', lines: line },
      }),
    ).rejects.toMatchObject({ code: 'day_past' })
    const cakeId = id()
    const body = { dueDay: '2027-01-05', name: 'B', lines: line }
    await co.owner.call(bakeryApi.takeOrder, { params: { id: cakeId }, body })
    await co.owner.call(bakeryApi.setStatus, { params: { id: cakeId }, body: { status: 'cancelled' } })
    await expect(co.owner.call(bakeryApi.takeOrder, { params: { id: cakeId }, body })).rejects.toMatchObject({
      code: 'order_made',
    })
    await expect(co.owner.call(bakeryApi.collect, { params: { id: cakeId } })).rejects.toMatchObject({
      code: 'order_made',
    })
  })
})

describe('the counter', () => {
  it('sells by weight, typed or from the scale', async () => {
    expect((await co.owner.call(bakeryApi.scale)).grams).toBeNull()
    await co.owner.call(bakeryApi.saveScale, { body: { kind: 'test' } })
    const grams = (await co.owner.call(bakeryApi.scale)).grams as number
    const { checkId } = await co.owner.call(bakeryApi.weighAndSell, {
      body: { lines: [{ menuItemId: menu.items.steak, qty: grams * 1_000 }] },
    })
    // A quarter of a kilo at AED 320.
    expect((await co.owner.call(paymentsApi.check, { params: { id: checkId } })).totalFils).toBe(8_000)
  })

  it('lowers the price from the set hour, and goes back when switched off', async () => {
    const price = async () => {
      const { checkId } = await co.owner.call(bakeryApi.weighAndSell, {
        body: { lines: [{ menuItemId: menu.items.latte, qty: 1_000 }] },
      })
      return (await co.owner.call(paymentsApi.check, { params: { id: checkId } })).totalFils
    }
    const markdown = { on: true, from: '20:00', percent: 25, itemIds: [menu.items.latte] }
    await co.owner.call(bakeryApi.saveMarkdown, { body: markdown })
    t.clock.set('2027-01-01T15:00:00Z') // 19:00
    expect(await price()).toBe(2_000)
    t.clock.set('2027-01-01T16:30:00Z') // 20:30
    expect(await price()).toBe(1_500)
    await co.owner.call(bakeryApi.saveMarkdown, { body: { ...markdown, on: false } })
    expect(await price()).toBe(2_000)
    t.clock.set('2027-01-01T08:00:00Z')
  })

  it('is for bakeries only', async () => {
    const other = await t.company()
    await expect(other.owner.call(bakeryApi.orders, { query: {} })).rejects.toMatchObject({
      code: 'pack_off',
    })
  })
})

describe('a day played in the bakery (#303 to #363)', () => {
  let shop: TestCompany
  let dishes: SeededMenu
  beforeAll(async () => {
    t.clock.set('2027-01-01T08:00:00Z')
    shop = await t.company({ venueTypes: ['bakery'] })
    dishes = await seedMenu(t, shop)
    await giveTrn(shop)
    await shop.owner.call(paymentsApi.openShift, { body: { drawer: 'Till', floatFils: 0 } })
  })

  const dueDay = '2027-01-03'
  const book = (body: Record<string, unknown>, cakeId = id()) =>
    shop.owner.call(bakeryApi.takeOrder, {
      params: { id: cakeId },
      body: {
        dueDay,
        name: 'Hessa',
        lines: [{ menuItemId: dishes.items.latte, qty: 1_000 }],
        ...body,
      } as never,
    })
  const deposit = (amountFils: number, paymentId = id()) => ({
    paymentId,
    method: 'cash' as const,
    amountFils,
  })
  const check = (checkId: string) => shop.owner.call(paymentsApi.check, { params: { id: checkId } })

  it('offers this order its own deposit on the bill, and no other (#303)', async () => {
    const mine = id()
    const other = id()
    const cakeId = id()
    await book({ name: 'Noura', deposit: deposit(500, other) })
    await book({ deposit: deposit(1_000, mine) }, cakeId)
    const { checkId } = await shop.owner.call(bakeryApi.collect, { params: { id: cakeId } })
    const view = await check(checkId)
    expect(view.deposits.filter((d) => d.matches).map((d) => d.id)).toEqual([mine])
  })

  it('asks the questions of the menu when the order is taken, so it can be collected (#305)', async () => {
    await t.as(shop, (ctx) =>
      ctx.tx.updateTable('catalog.option').set({ isDefault: false }).where('name', '=', 'Regular').execute(),
    )
    const lines = [{ menuItemId: dishes.items.margherita, qty: 1_000 }]
    await expect(book({ lines })).rejects.toMatchObject({ code: 'too_few_options' })
    const cakeId = id()
    const large = { optionId: dishes.options.Large as string, qty: 1 }
    const taken = await book({ lines: [{ ...lines[0], options: [large] }] }, cakeId)
    expect(taken.lines[0]?.options).toMatchObject([{ name: 'Large' }])
    const { checkId } = await shop.owner.call(bakeryApi.collect, { params: { id: cakeId } })
    expect((await check(checkId)).totalFils).toBe(taken.estimateFils)
  })

  it('takes no deposit above the price (#308)', async () => {
    await expect(book({ deposit: deposit(50_000) })).rejects.toMatchObject({ code: 'deposit_over_price' })
  })

  it('hands out a made cake without sending it to the kitchen again (#358)', async () => {
    const cakeId = id()
    await book({}, cakeId)
    const { checkId } = await shop.owner.call(bakeryApi.collect, { params: { id: cakeId } })
    const due = (await check(checkId)).cashDueFils
    await shop.owner.call(paymentsApi.pay, {
      params: { id: checkId },
      body: { paymentId: id(), method: 'cash', amountFils: due },
    })
    await t.drainEvents()
    const board = await shop.owner.call(orderingApi.kitchen, { query: {} })
    expect(board.tickets).toEqual([])
  })

  it('takes the price of the day an order is for, not tonight’s (#307)', async () => {
    const markdown = { on: true, from: '20:00', percent: 25, itemIds: [dishes.items.latte] }
    await shop.owner.call(bakeryApi.saveMarkdown, { body: markdown })
    // Tonight, after the end-of-day price has started.
    t.clock.set('2027-01-01T20:30:00+04:00')
    const cakeId = id()
    const taken = await book({ dueTime: '12:00', deposit: deposit(2_000) }, cakeId)
    const tomorrow = taken.estimateFils
    const tonight = await book({ dueDay: '2027-01-01', dueTime: null })
    expect(tonight.estimateFils).toBeLessThan(tomorrow)
    // Handed out early, in the evening before: still the price of its day.
    const { checkId } = await shop.owner.call(bakeryApi.collect, { params: { id: cakeId } })
    expect((await check(checkId)).totalFils).toBe(tomorrow)
    t.clock.set('2027-01-01T08:00:00Z')
    await shop.owner.call(bakeryApi.saveMarkdown, { body: { ...markdown, on: false } })
  })

  it('says what is owed back when an edit takes the price below the deposit (#308)', async () => {
    const cakeId = id()
    const paymentId = id()
    const two = [{ menuItemId: dishes.items.latte, qty: 2_000 }]
    const taken = await book({ name: 'Salma', lines: two, deposit: deposit(3_000, paymentId) }, cakeId)
    expect(taken.overFils).toBe(0)
    const edited = await book({ name: 'Salma', deposit: deposit(3_000, paymentId) }, cakeId)
    expect(edited).toMatchObject({ depositFils: 3_000, overFils: 3_000 - edited.estimateFils })
    const notices = await t.as(shop, (ctx) =>
      ctx.tx
        .selectFrom('platform.notification')
        .select(['kind', 'params'])
        .where('kind', '=', 'segments.deposit_over')
        .execute(),
    )
    expect(notices).toHaveLength(1)
    expect(notices[0]?.params).toMatchObject({ name: 'Salma' })
  })

  it('says the deposit is owed when an order is called off (#359)', async () => {
    const cakeId = id()
    await book({ name: 'Fatima', deposit: deposit(500) }, cakeId)
    await shop.owner.call(bakeryApi.setStatus, { params: { id: cakeId }, body: { status: 'cancelled' } })
    const { items } = await shop.owner.call(identityApi.listNotifications, { query: {} })
    expect(items.map((n) => n.kind)).toContain('segments.deposit_owed')
  })

  it('shows an order from a phone or the web for a later day among what to make (#306)', async () => {
    const order = await shop.owner.call(orderingApi.openOrder, {
      body: { channel: 'phone', customerName: 'Rana', dueAt: '2027-01-05T15:00:00+04:00' },
    })
    await shop.owner.call(orderingApi.addLines, {
      params: { id: order.id },
      body: { lines: [{ menuItemId: dishes.items.latte, qty: 3_000 }], send: true },
    })
    expect(await shop.owner.call(bakeryApi.production, { query: { day: '2027-01-05' } })).toMatchObject([
      { qty: 3_000, notes: [{ online: true }] },
    ])
    expect(await shop.owner.call(bakeryApi.online)).toMatchObject([
      { name: 'Rana', dueAt: '2027-01-05T11:00:00.000Z' },
    ])
  })

  it('charges an order for a later day the price of that time, not tonight’s (#307)', async () => {
    const markdown = { on: true, from: '20:00', percent: 25, itemIds: [dishes.items.latte] }
    await shop.owner.call(bakeryApi.saveMarkdown, { body: markdown })
    t.clock.set('2027-01-01T18:00:00Z') // 22:00
    const ordered = async (dueAt?: string) => {
      const order = await shop.owner.call(orderingApi.openOrder, {
        body: { channel: 'phone', ...(dueAt ? { dueAt } : {}) },
      })
      const view = await shop.owner.call(orderingApi.addLines, {
        params: { id: order.id },
        body: { lines: [{ menuItemId: dishes.items.latte, qty: 1_000 }], send: false },
      })
      return view.lines[0]?.unitPriceFils
    }
    expect(await ordered()).toBe(1_500)
    expect(await ordered('2027-01-02T12:00:00+04:00')).toBe(2_000)
    await shop.owner.call(bakeryApi.saveMarkdown, { body: { ...markdown, on: false } })
    t.clock.set('2027-01-01T08:00:00Z')
  })
})
