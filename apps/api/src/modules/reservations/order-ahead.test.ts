import {
  reservationsApi as api,
  BookingRules,
  floorApi,
  guestOrderingApi,
  identityApi,
  orderingApi,
  paymentsApi,
  purchasingApi,
  ShopSettings,
  stockApi,
  taxApi,
} from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import {
  books,
  giveTrn,
  payOnline,
  sentBack,
  tellGateway,
  useTestGateway,
} from '../../../test/payments-fixture.ts'

// Ordering and paying ahead of a booking. The clock starts on Friday 1 January 2027, 12:00 in Dubai.

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const DAY = '2027-01-01'
/** 20:00 in Dubai. */
const START = '2027-01-01T16:00:00.000Z'

async function venue(rules: Record<string, unknown> = {}, branch: Record<string, unknown> = {}) {
  t.clock.set('2027-01-01T08:00:00Z')
  const company = await t.company(branch)
  await company.owner.call(floorApi.quickSetup, { body: { areas: [{ name: 'Hall', count: 2, seats: 4 }] } })
  const menu: SeededMenu = await seedMenu(t, company)
  await giveTrn(company)
  await useTestGateway(company)
  await company.owner.call(api.saveRules, {
    body: BookingRules.parse({
      online: true,
      orderAhead: true,
      spend: [{ id: crypto.randomUUID(), minSpendFils: 50_000 }],
      ...rules,
    }),
  })
  const guest = t.anonymous()
  let phone = 0
  const bookOne = async () => {
    phone += 1
    const made = await guest.call(api.onlineBook, {
      params: { branchId: company.branchId },
      body: {
        date: DAY,
        time: '20:00',
        partySize: 2,
        name: 'Omar',
        phone: `050123456${phone}`,
        language: 'en',
        allergies: ['milk'],
        allergyConsent: true,
        requestKey: crypto.randomUUID(),
      },
    })
    const token = made.token
    const view = () => guest.call(api.myOrderAhead, { params: { token } })
    const send = (more: Record<string, unknown> = {}) =>
      guest.call(api.myOrderSend, {
        params: { token },
        body: {
          lines: [{ menuItemId: menu.items.margherita, qty: 1_000, confirmAllergy: true }],
          readyAt: START,
          acceptRule: true,
          language: 'en',
          ...more,
        },
      })
    return { token, view, send }
  }
  const first = await bookOne()
  const license = async () => {
    const [hall] = (await company.owner.call(floorApi.getPlan)).areas
    await company.owner.call(floorApi.saveArea, {
      params: { id: hall?.id as string },
      body: { name: 'Hall', smoking: false, outdoor: false, licensed: true },
    })
  }
  const pay = async (payUrl: string) => {
    await payOnline(t, payUrl)
    await t.drainEvents()
  }
  const kitchen = () => company.owner.call(orderingApi.kitchen, { query: {} })
  const booking = async () => (await company.owner.call(api.day, { query: { date: DAY } })).reservations[0]
  const notices = async () =>
    (await company.owner.call(identityApi.listNotifications, { query: {} })).items.map((n) => n.kind)
  return {
    company,
    owner: company.owner,
    menu,
    guest,
    ...first,
    bookAnother: bookOne,
    license,
    pay,
    kitchen,
    booking,
    notices,
  }
}

const tickets = async (v: Awaited<ReturnType<typeof venue>>) =>
  v.company.owner
    .call(orderingApi.kitchen, { query: {} })
    .then((k) => k.tickets.map((x) => `${x.state}:${x.customerName}`))

describe('ordering ahead', () => {
  it('offers the menu without what needs an ID, and asks the guest to accept the rule', async () => {
    const v = await venue()
    const seen = await v.view()
    expect(seen.freeHours).toBeNull()
    expect(seen.earliest).toBe(START)
    const ids = seen.menu.items.map((i) => i.id)
    expect(ids).toContain(v.menu.items.margherita)
    expect(ids).not.toContain(v.menu.items.mojito)
    await expect(v.send({ acceptRule: false })).rejects.toMatchObject({ status: 422 })
    await expect(v.send({ lines: [{ menuItemId: v.menu.items.mojito, qty: 1_000 }] })).rejects.toMatchObject({
      code: 'not_sold_here',
    })
    await expect(v.send({ readyAt: '2027-01-01T20:00:00.000Z' })).rejects.toMatchObject({
      code: 'ready_time',
    })
  })

  it('reaches the kitchen only once paid, in time, with the allergy, and counts towards the minimum', async () => {
    const v = await venue()
    const { payUrl } = await v.send()
    await t.drainEvents()
    expect(await tickets(v)).toEqual([])
    await v.pay(payUrl)
    const order = (await v.view()).order
    expect(order).toMatchObject({ state: 'paid', readyAt: START })
    const held = (await v.kitchen()).tickets
    expect(held).toHaveLength(1)
    expect(held[0]).toMatchObject({ state: 'held', customerName: expect.stringMatching(/^Omar · \d/) })
    expect(held[0]?.allergies).toContain('milk')
    expect((await v.booking())?.aheadFils).toBe(order?.totalFils)
    await expect(v.send()).rejects.toMatchObject({ code: 'ahead_paid' })

    // Late: the food waits too. Then its time comes and it is fired by itself.
    await v.guest.call(api.myOrderTime, {
      params: { token: v.token },
      body: { readyAt: '2027-01-01T16:30:00.000Z' },
    })
    t.clock.set('2027-01-01T16:00:00Z')
    await t.app.worker.runDueSchedules()
    expect((await v.kitchen()).tickets[0]?.state).toBe('held')
    t.clock.set('2027-01-01T16:29:00Z')
    await t.app.worker.runDueSchedules()
    expect((await v.kitchen()).tickets[0]?.state).toBe('new')
  })

  it('leaves only the rest of the minimum to spend at the table', async () => {
    const v = await venue()
    await v.pay((await v.send()).payUrl)
    const total = (await v.view()).order?.totalFils ?? 0
    expect(total).toBeGreaterThan(0)
    t.clock.set(START)
    await v.owner.call(api.setStatus, {
      params: { id: (await v.booking())?.id as string },
      body: { action: 'seat' },
    })
    await t.drainEvents()
    const order = (await v.owner.call(orderingApi.board)).orders[0]
    const meter = await v.owner.call(api.orderSpend, { params: { id: order?.id as string } })
    expect(meter.spend).toMatchObject({ minSpendFils: 50_000 - total, remainingFils: 50_000 - total })
  })

  it('keeps the money by default when the guest cancels, and takes the food from the kitchen', async () => {
    const v = await venue()
    await v.pay((await v.send()).payUrl)
    await v.guest.call(api.myCancel, { params: { token: v.token } })
    await t.drainEvents()
    expect(await tickets(v)).toEqual([])
    expect(await v.notices()).not.toContain('reservations.ahead_to_return')
  })

  const refunds = async (v: Awaited<ReturnType<typeof venue>>) => {
    await t.drainEvents()
    let credited = 0
    for (const invoice of (await v.owner.call(taxApi.listInvoices, { query: {} })).items) {
      const { creditNotes } = await v.owner.call(taxApi.getInvoice, { params: { id: invoice.id } })
      credited += creditNotes.reduce((sum, n) => sum + n.totals.totalFils, 0)
    }
    return credited
  }

  it('sends the money back by itself when the venue cancels, or within a softer rule', async () => {
    const v = await venue()
    await v.pay((await v.send()).payUrl)
    const total = (await v.view()).order?.totalFils ?? 0
    await v.owner.call(api.setStatus, {
      params: { id: (await v.booking())?.id as string },
      body: { action: 'cancel', waiveFee: true },
    })
    expect(await refunds(v)).toBe(total)
    // Not only credited: the payment company has sent it, with nobody pressing anything.
    expect(await sentBack(t, v.company.branchId)).toBe(total)
    expect(await v.owner.call(paymentsApi.owedRefunds)).toEqual([])
    expect((await v.booking())?.aheadFils).toBe(0)
    // Asked again, nothing is paid twice.
    await t.drainEvents()
    expect(await refunds(v)).toBe(total)

    const soft = await venue({ aheadFreeHours: 2 })
    expect((await soft.view()).freeHours).toBe(2)
    await soft.pay((await soft.send()).payUrl)
    const mine = await soft.guest.call(api.myBooking, { params: { token: soft.token } })
    expect(mine.aheadBackFils).toBe(mine.aheadFils)
    await soft.guest.call(api.myCancel, { params: { token: soft.token } })
    expect(await refunds(soft)).toBe(mine.aheadFils)
    expect(await sentBack(t, soft.company.branchId)).toBe(mine.aheadFils)
  })

  it('measures the refund rule from the time that was paid for, however the booking is moved', async () => {
    const v = await venue({ aheadFreeHours: 24 })
    await v.pay((await v.send()).payUrl)
    // Eight hours before: past the free time. Moving to next week does not buy it back.
    await v.guest.call(api.myChange, {
      params: { token: v.token },
      body: { date: '2027-01-08', time: '20:00', partySize: 2 },
    })
    const moved = await v.guest.call(api.myBooking, { params: { token: v.token } })
    expect(moved.aheadBackFils ?? 0).toBe(0)
    await v.guest.call(api.myCancel, { params: { token: v.token } })
    expect(await refunds(v)).toBe(0)
  })

  it('puts the booking back when a raise is not paid, and touches nothing of what was paid', async () => {
    const perHead = { minSpendFils: 10_000, depositFils: 5_000, perPerson: true, prepay: true }
    const v = await venue({ spend: [{ id: crypto.randomUUID(), ...perHead }] })
    await payOnline(t, (await v.guest.call(api.myDeposit, { params: { token: v.token } })).payUrl)
    await t.drainEvents()
    await v.pay((await v.send()).payUrl)
    await v.guest.call(api.myChange, {
      params: { token: v.token },
      body: { date: DAY, time: '20:00', partySize: 4 },
    })
    expect(await v.booking()).toMatchObject({ partySize: 4, depositFils: 40_000 })
    t.clock.advance({ minutes: 30 })
    await t.app.worker.runDueSchedules()
    await t.drainEvents()
    expect(await v.booking()).toMatchObject({ status: 'booked', partySize: 2, depositFils: 20_000 })
    expect(await refunds(v)).toBe(0)
  })

  it('gives the new time its own free time when the venue moves a booking', async () => {
    const v = await venue({ aheadFreeHours: 24 })
    await v.pay((await v.send()).payUrl)
    const total = (await v.view()).order?.totalFils ?? 0
    await v.owner.call(api.change, {
      params: { id: (await v.booking())?.id as string },
      body: { date: '2027-01-08', time: '20:00' },
    })
    await v.guest.call(api.myCancel, { params: { token: v.token } })
    expect(await refunds(v)).toBe(total)
  })

  it('keeps it when staff cancel for the guest and the rule says so', async () => {
    const v = await venue()
    await v.pay((await v.send()).payUrl)
    await v.owner.call(api.setStatus, {
      params: { id: (await v.booking())?.id as string },
      body: { action: 'cancel' },
    })
    expect(await refunds(v)).toBe(0)
  })

  it('credits and pays back at once what the venue cannot serve', async () => {
    const v = await venue()
    await v.pay(
      (
        await v.send({
          lines: [
            { menuItemId: v.menu.items.margherita, qty: 1_000, confirmAllergy: true },
            {
              menuItemId: v.menu.items.latte,
              qty: 1_000,
              options: [{ optionId: v.menu.options['Full fat'] ?? '' }],
              confirmAllergy: true,
            },
          ],
        })
      ).payUrl,
    )
    const id = (await v.booking())?.id as string
    const before = (await v.owner.call(api.aheadOfBooking, { params: { id } })).order
    const pizza = before?.lines.find((l) => l.name === 'Margherita')
    const requestId = crypto.randomUUID()
    const body = { requestId, lineIds: [pizza?.id as string], message: 'No more dough tonight' }
    await v.owner.call(api.aheadCannotServe, { params: { id }, body })
    await v.owner.call(api.aheadCannotServe, { params: { id }, body })
    const back = await refunds(v)
    expect(back).toBeGreaterThan(0)
    expect(await sentBack(t, v.company.branchId)).toBe(back)
    expect((await v.booking())?.aheadFils).toBe((before?.totalFils ?? 0) - back)
    const kitchen = (await v.kitchen()).tickets.flatMap((x) => x.lines.map((l) => l.name))
    expect(kitchen).not.toContain('Margherita')
    const now = (await v.owner.call(api.aheadOfBooking, { params: { id } })).order
    expect(now?.lines.map((l) => l.name)).not.toContain('Margherita')
    expect((await v.view()).order?.totalFils).toBe((before?.totalFils ?? 0) - back)
    expect(await v.guest.call(api.myBooking, { params: { token: v.token } })).toMatchObject({
      venueNote: 'No more dough tonight',
    })
    const waiter = await t.person(v.company, 'waiter')
    await expect(
      waiter.call(api.aheadCannotServe, {
        params: { id },
        body: { ...body, requestId: crypto.randomUUID() },
      }),
    ).rejects.toMatchObject({ status: 403 })
  })

  const cancelled = async (v: Awaited<ReturnType<typeof venue>>) => {
    await v.owner.call(api.setStatus, {
      params: { id: (await v.booking())?.id as string },
      body: { action: 'cancel', waiveFee: true },
    })
    await t.drainEvents()
  }
  const mine = (v: Awaited<ReturnType<typeof venue>>) =>
    v.guest.call(api.myBooking, { params: { token: v.token } })
  const everyMinute = async (minutes: number) => {
    t.clock.advance({ minutes })
    await t.app.worker.runDueSchedules()
    await t.drainEvents()
  }

  it('asks again while the payment company does not answer, and says so until it is sent', async () => {
    const v = await venue()
    await v.pay((await v.send()).payUrl)
    const total = (await v.view()).order?.totalFils ?? 0
    await tellGateway(t, v.company.branchId, 'unreachable')
    await cancelled(v)
    await everyMinute(2)
    expect(await sentBack(t, v.company.branchId)).toBe(0)
    expect((await mine(v)).refund).toMatchObject({ fils: total, state: 'sending', sentAt: null })
    await tellGateway(t, v.company.branchId, 'paid')
    await everyMinute(2)
    await everyMinute(2)
    expect(await sentBack(t, v.company.branchId)).toBe(total)
    expect((await mine(v)).refund).toMatchObject({ fils: total, state: 'sent' })
    expect((await mine(v)).refund?.sentAt).toBeTruthy()
    expect(await v.notices()).not.toContain('payments.in_doubt')
  })

  it('pays once when the company did it and its answer was lost', async () => {
    const v = await venue()
    await v.pay((await v.send()).payUrl)
    const total = (await v.view()).order?.totalFils ?? 0
    await tellGateway(t, v.company.branchId, 'drops')
    await cancelled(v)
    await everyMinute(2)
    expect((await mine(v)).refund).toMatchObject({ state: 'sending' })
    await tellGateway(t, v.company.branchId, 'paid')
    await everyMinute(2)
    expect(await sentBack(t, v.company.branchId)).toBe(total)
    expect((await mine(v)).refund).toMatchObject({ fils: total, state: 'sent' })
  })

  it('tells a person when the company refuses, or stays silent for a day, and promises the guest nothing', async () => {
    for (const state of ['refuses', 'unreachable'] as const) {
      const v = await venue()
      await v.pay((await v.send()).payUrl)
      await tellGateway(t, v.company.branchId, state)
      await cancelled(v)
      if (state === 'unreachable') await everyMinute(25 * 60)
      expect((await mine(v)).refund).toMatchObject({ state: 'problem', sentAt: null })
      expect(await v.notices()).toContain('payments.in_doubt')
      expect(await sentBack(t, v.company.branchId)).toBe(0)
    }
  })

  /** Dough for the pizza: 200 g each, 10 kg bought. */
  const stocked = async (v: Awaited<ReturnType<typeof venue>>) => {
    const owner = v.company.owner
    const [supplier, dough] = [crypto.randomUUID(), crypto.randomUUID()]
    await owner.call(purchasingApi.saveSupplier, { params: { id: supplier }, body: { name: 'Gulf Foods' } })
    await owner.call(stockApi.saveIngredient, {
      params: { id: dough },
      body: { name: 'Dough', category: 'other', baseUnit: 'g', allergens: [] } as never,
    })
    await owner.call(stockApi.saveRecipe, {
      params: { kind: 'item', id: v.menu.items.margherita },
      body: { outputQty: 1_000, lines: [{ ingredientId: dough, qty: 200_000 }] } as never,
    })
    await owner.call(purchasingApi.postBill, {
      body: {
        supplierId: supplier,
        number: 'B1',
        date: DAY,
        receiveNow: true,
        lines: [
          {
            account: 'stock',
            description: 'dough',
            ingredientId: dough,
            qty: 10_000_000,
            netFils: 10_000,
            vatFils: 0,
          },
        ],
      },
    })
    await t.drainEvents()
    return async () => (await owner.call(stockApi.list)).find((r) => r.id === dough)?.onHandQty
  }
  const costs = async (v: Awaited<ReturnType<typeof venue>>) => {
    await t.drainEvents()
    const all = await books(v.company, DAY)
    const sum = (like: RegExp) =>
      Object.entries(all).reduce((total, [name, fils]) => total + (like.test(name) ? fils : 0), 0)
    return { sales: sum(/cost of/i), waste: sum(/waste/i) }
  }

  it('puts the ingredients back when it is cancelled before anybody cooked it', async () => {
    const v = await venue()
    const onHand = await stocked(v)
    await v.pay((await v.send()).payUrl)
    await t.drainEvents()
    expect(await onHand()).toBe(9_800_000)
    await cancelled(v)
    await t.drainEvents()
    expect(await onHand()).toBe(10_000_000)
    expect(await costs(v)).toEqual({ sales: 0, waste: 0 })
    expect(await tickets(v)).toEqual([])
  })

  it('keeps cooked food out of stock as waste with its reason, and marks it cancelled for the kitchen', async () => {
    const v = await venue()
    const onHand = await stocked(v)
    await v.pay((await v.send()).payUrl)
    t.clock.set(START)
    await t.app.worker.runDueSchedules()
    const id = (await v.kitchen()).tickets[0]?.id as string
    const bump = () =>
      v.owner.call(orderingApi.bumpTicket, {
        params: { id },
        body: { from: 'new', sawAllergies: ['milk', 'gluten'] },
      })
    await bump()
    await bump()
    expect((await v.kitchen()).tickets[0]?.state).toBe('preparing')
    await cancelled(v)
    await t.drainEvents()
    // What the kitchen's screen reads, now and after any reload.
    expect((await v.kitchen()).tickets[0]?.lines.map((l) => l.cancelled)).toEqual([true])
    expect(await onHand()).toBe(9_800_000)
    const [entry] = (await v.owner.call(stockApi.log)).filter((e) => e.kind === 'waste')
    expect(entry).toMatchObject({ reason: 'order_cancelled', qty: 1_000 })
    const after = await costs(v)
    expect(after.sales).toBe(0)
    expect(after.waste).toBeGreaterThan(0)
  })

  it('returns only what the venue cannot serve, once', async () => {
    const v = await venue()
    const onHand = await stocked(v)
    const two = { menuItemId: v.menu.items.margherita, qty: 2_000, confirmAllergy: true }
    await v.pay((await v.send({ lines: [two] })).payUrl)
    await t.drainEvents()
    expect(await onHand()).toBe(9_600_000)
    const id = (await v.booking())?.id as string
    const line = (await v.owner.call(api.aheadOfBooking, { params: { id } })).order?.lines[0]
    const body = { requestId: crypto.randomUUID(), lineIds: [line?.id as string] }
    await v.owner.call(api.aheadCannotServe, { params: { id }, body })
    await v.owner.call(api.aheadCannotServe, { params: { id }, body })
    await t.drainEvents()
    expect(await onHand()).toBe(10_000_000)
    await cancelled(v)
    await t.drainEvents()
    expect(await onHand()).toBe(10_000_000)
  })

  it('marks food already started as cancelled on the kitchen screen, and takes away the rest', async () => {
    const v = await venue()
    await v.pay((await v.send()).payUrl)
    t.clock.set(START)
    await t.app.worker.runDueSchedules()
    const id = (await v.company.owner.call(orderingApi.kitchen, { query: {} })).tickets[0]?.id as string
    const bump = () =>
      v.company.owner.call(orderingApi.bumpTicket, {
        params: { id },
        body: { from: 'new', sawAllergies: ['milk', 'gluten'] },
      })
    await bump()
    await bump()
    expect((await v.kitchen()).tickets[0]?.state).toBe('preparing')
    await cancelled(v)
    // What the kitchen's screen reads, now and after any reload.
    expect((await v.kitchen()).tickets[0]?.lines.map((l) => l.cancelled)).toEqual([true])
  })

  const noShow = async (v: Awaited<ReturnType<typeof venue>>) => {
    t.clock.set('2027-01-01T16:20:00Z')
    await v.owner.call(api.setStatus, {
      params: { id: (await v.booking())?.id as string },
      body: { action: 'no_show' },
    })
    await t.drainEvents()
  }
  const bringBack = async (v: Awaited<ReturnType<typeof venue>>) => {
    await v.owner.call(api.setStatus, {
      params: { id: (await v.booking())?.id as string },
      body: { action: 'restore' },
    })
    await t.drainEvents()
  }
  const cooking = (v: Awaited<ReturnType<typeof venue>>) =>
    v
      .kitchen()
      .then((k) =>
        k.tickets.flatMap((x) => x.lines.filter((l) => !l.cancelled).map((l) => `${x.state}:${l.name}`)),
      )

  it('sends paid food to the kitchen again when the party is brought back, and takes it from stock once', async () => {
    const v = await venue()
    const onHand = await stocked(v)
    await v.pay((await v.send()).payUrl)
    await t.drainEvents()
    await noShow(v)
    expect(await onHand()).toBe(10_000_000)
    expect(await cooking(v)).toEqual([])
    await bringBack(v)
    // Pressed again: there is nothing to bring back, and nothing moves twice.
    await expect(bringBack(v)).rejects.toMatchObject({ code: 'wrong_step' })
    expect(await cooking(v)).toEqual(['new:Margherita'])
    expect(await onHand()).toBe(9_800_000)
    // Nothing moved with the money, and doing it all again is still once each.
    expect(await sentBack(t, v.company.branchId)).toBe(0)
    await noShow(v)
    expect(await onHand()).toBe(10_000_000)
    await bringBack(v)
    expect(await onHand()).toBe(9_800_000)
    expect(await cooking(v)).toEqual(['new:Margherita'])
    expect((await costs(v)).sales).toBeGreaterThan(0)
  })

  it('cooks again what was thrown away, and keeps the waste written down', async () => {
    const v = await venue()
    const onHand = await stocked(v)
    await v.pay((await v.send()).payUrl)
    t.clock.set(START)
    await t.app.worker.runDueSchedules()
    const id = (await v.kitchen()).tickets[0]?.id as string
    const bump = () =>
      v.owner.call(orderingApi.bumpTicket, {
        params: { id },
        body: { from: 'new', sawAllergies: ['milk', 'gluten'] },
      })
    await bump()
    await bump()
    await noShow(v)
    await bringBack(v)
    expect(await cooking(v)).toEqual(['new:Margherita'])
    expect(await onHand()).toBe(9_600_000)
    const books = await costs(v)
    expect(books.waste).toBeGreaterThan(0)
    expect(books.sales).toBe(books.waste)
  })

  it('gives the money back by itself when the day it was for is over', async () => {
    const v = await venue()
    await v.pay((await v.send()).payUrl)
    const total = (await v.view()).order?.totalFils ?? 0
    await noShow(v)
    t.clock.set('2027-01-02T10:00:00Z')
    await bringBack(v)
    expect(await sentBack(t, v.company.branchId)).toBe(total)
    expect((await v.booking())?.aheadFils).toBe(0)
    expect(await cooking(v)).toEqual([])
    expect((await mine(v)).refund).toMatchObject({ fils: total, state: 'sent' })
    expect(await v.notices()).toContain('reservations.ahead_take_again')
  })

  it('takes alcohol ahead only with the yes, a licensed table, the age, and makes it once the ID is seen', async () => {
    const drink = (v: Awaited<ReturnType<typeof venue>>) => ({
      lines: [{ menuItemId: v.menu.items.mojito, qty: 1_000, confirmAllergy: true }],
    })
    const no = await venue({}, { alcoholLicensed: true })
    await expect(no.send(drink(no))).rejects.toMatchObject({ code: 'not_sold_here' })

    const v = await venue({ aheadAlcohol: true }, { alcoholLicensed: true })
    // The table is not in the licensed part yet.
    expect((await v.view()).menu.items.map((i) => i.id)).not.toContain(v.menu.items.mojito)
    await v.license()
    expect((await v.view()).menu.items.map((i) => i.id)).toContain(v.menu.items.mojito)
    await expect(v.send(drink(v))).rejects.toMatchObject({ code: 'age_needed' })
    await v.pay((await v.send({ ...drink(v), confirmedAge: 21 })).payUrl)

    t.clock.set(START)
    await t.app.worker.runDueSchedules()
    const held = (await v.kitchen()).tickets
    expect(held.map((x) => x.state)).toEqual(['held'])
    const id = (await v.booking())?.id as string
    expect((await v.owner.call(api.aheadOfBooking, { params: { id } })).idNeeded).toBe(true)
    await expect(
      v.owner.call(orderingApi.fire, { params: { id: held[0]?.orderId as string }, body: {} }),
    ).rejects.toMatchObject({ code: 'order_closed' })
    await v.owner.call(api.aheadIdSeen, { params: { id }, body: { document: 'passport' } })
    expect((await v.kitchen()).tickets.map((x) => x.state)).toEqual(['new'])
    expect((await v.owner.call(api.aheadOfBooking, { params: { id } })).idNeeded).toBe(false)
  })

  it('refuses a time the kitchen is already full for', async () => {
    const v = await venue()
    await v.owner.call(guestOrderingApi.saveShop, { body: ShopSettings.parse({ busyPerQuarter: 1 }) })
    await v.owner.call(guestOrderingApi.slowShop, { body: { busy: true } })
    await v.send()
    const other = await v.bookAnother()
    // The busy kitchen also needs longer notice.
    expect((await other.view()).earliest).toBe(START)
    await expect(other.send()).rejects.toMatchObject({ code: 'slot_full' })
    await other.send({ readyAt: '2027-01-01T16:15:00.000Z' })
  })

  it('is closed where the venue has not switched it on', async () => {
    const v = await venue({ orderAhead: false })
    await expect(v.view()).rejects.toMatchObject({ code: 'ahead_off' })
    await expect(v.send()).rejects.toMatchObject({ code: 'ahead_off' })
  })
})

describe('something extra while booking', () => {
  it('offers the items the venue chose, only while ordering ahead is open', async () => {
    const v = await venue()
    const look = () => t.anonymous().call(api.venue, { params: { branchId: v.company.branchId } })
    expect((await look()).extras).toEqual([])
    const { rules } = await v.company.owner.call(api.getRules)
    const choose = (more: Record<string, unknown> = {}) =>
      v.company.owner.call(api.saveRules, {
        body: { ...rules, aheadExtras: [v.menu.items.margherita, crypto.randomUUID()], ...more },
      })
    await choose()
    expect((await look()).extras).toEqual([
      expect.objectContaining({ id: v.menu.items.margherita, needsId: false }),
    ])
    await choose({ orderAhead: false })
    expect((await look()).extras).toEqual([])
  })
})
