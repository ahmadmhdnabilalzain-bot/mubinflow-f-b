import {
  channelsApi,
  complianceApi,
  inboxApi,
  ledgerApi,
  orderingApi,
  paymentsApi,
} from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { registerForVat, seedApp } from '../../../test/channels-fixture.ts'
import { ApiError, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { deliverOutbox } from '../inbox/index.ts'
import { testOutbox } from '../inbox/infrastructure/providers.ts'

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let app: { id: string; secret: string }
const driver = newId()
const other = newId()

beforeAll(async () => {
  t = await createTestApp()
  t.clock.set('2027-01-01T15:00:00Z')
  company = await t.company()
  await registerForVat(company)
  menu = await seedMenu(t, company)
  app = await seedApp(company, { mode: 'by_hand' })
  await company.owner.call(channelsApi.saveDriver, {
    params: { id: driver },
    body: {
      name: 'Bilal Khan',
      phone: '050 000 0000',
      expires: { licence: '2027-06-01', rider_permit: '2027-06-01' },
    },
  })
  await company.owner.call(channelsApi.saveDriver, {
    params: { id: other },
    body: { name: 'Omar', expires: { licence: '2026-12-31' } },
  })
})
afterAll(() => t.close())

const failsWith = (promise: Promise<unknown>, code: string) =>
  expect(promise).rejects.toSatisfy((e) => e instanceof ApiError && e.code === code)
const board = () => company.owner.call(channelsApi.deliveries)

/** An order with an address, not yet paid. */
const order = async () => {
  const { order: taken } = await company.owner.call(channelsApi.typeOrder, {
    body: {
      appId: app.id,
      code: newId().slice(-6),
      ownDelivery: true,
      address: 'Villa 12, Al Wasl',
      lines: [{ menuItemId: menu.items.margherita, qty: 1 }],
    },
  })
  return taken
}

/** The kitchen cooks the order, as its screen does, so that a driver may take it. */
async function cook(orderId: string) {
  for (const from of ['new', 'preparing'] as const) {
    const { tickets } = await company.owner.call(orderingApi.kitchen, { query: {} })
    for (const ticket of tickets.filter((x) => x.orderId === orderId && x.state === from)) {
      await company.owner.call(orderingApi.bumpTicket, { params: { id: ticket.id }, body: { from } })
    }
  }
}

it('gives an order to a driver, who takes it out and delivers it', async () => {
  const taken = await order()
  const orderId = taken.orderId as string
  await failsWith(
    company.owner.call(channelsApi.assign, { params: { id: orderId }, body: { driverId: other } }),
    'driver_licence_expired',
  )
  await company.owner.call(channelsApi.assign, { params: { id: orderId }, body: { driverId: driver } })
  await cook(orderId)
  await company.owner.call(channelsApi.deliveryState, { params: { id: orderId }, body: { state: 'out' } })
  await failsWith(
    company.owner.call(channelsApi.assign, { params: { id: orderId }, body: { driverId: null } }),
    'delivery_under_way',
  )

  const out = (await board()).deliveries.find((d) => d.orderId === orderId)
  expect(out).toMatchObject({ state: 'out', driverName: 'Bilal Khan', toCollectFils: 4_500 })
  const token = out?.trackingUrl?.split('/').pop() as string
  const seen = await t.anonymous().call(channelsApi.track, { params: { token } })
  expect(seen).toMatchObject({ state: 'out', driverName: 'Bilal', driverPhone: '050 000 0000' })
  expect(JSON.stringify(seen)).not.toContain('Al Wasl')

  await company.owner.call(channelsApi.deliveryState, {
    params: { id: orderId },
    body: { state: 'delivered' },
  })
  expect((await board()).drivers.find((d) => d.id === driver)?.cashToHandInFils).toBe(4_500)

  const take = () =>
    company.owner.call(channelsApi.handInCash, {
      params: { id: driver },
      body: { countedFils: 4_400, orderIds: [orderId] },
    })
  // The cash goes into a till shift, so the person counting it in needs one.
  await failsWith(take(), 'no_shift')
  const shift = await company.owner.call(paymentsApi.openShift, {
    body: { drawer: 'Till 1', floatFils: 20_000 },
  })
  const results = await Promise.allSettled([take(), take()])
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
  expect(results.find((r) => r.status === 'fulfilled')).toMatchObject({
    value: { expectedFils: 4_500, differenceFils: -100 },
  })
  expect((await company.owner.call(orderingApi.order, { params: { id: orderId } })).status).toBe('closed')
  expect((await board()).drivers.find((d) => d.id === driver)?.cashToHandInFils).toBe(0)

  // 45.00 went into the drawer by the books, 44.00 by the count: the shift shows the 1.00.
  const counted = await company.owner.call(paymentsApi.countShift, {
    params: { id: shift.id },
    body: { notes: [{ fils: 100, count: 244 }] },
  })
  expect(counted).toMatchObject({ countedFils: 24_400, differenceFils: -100 })
  const closed = await company.owner.call(paymentsApi.closeShift, {
    params: { id: shift.id },
    body: { toSafeFils: 0 },
  })
  expect(closed).toMatchObject({ expectedCashFils: 24_500, countedCashFils: 24_400 })
  await t.drainEvents()
  const { trialBalance } = await company.owner.call(ledgerApi.statements, {
    query: { from: '2027-01-01', to: '2027-01-31' },
  })
  const balances = Object.fromEntries(trialBalance.map((r) => [r.name, r.debitFils - r.creditFils]))
  expect(balances['Cash in the tills']).toBe(24_400)
})

it('collects to the coin and sends the guest where to follow the driver', async () => {
  await company.owner.call(inboxApi.saveAccount, {
    params: { branchId: company.branchId },
    body: { channel: 'sms', provider: 'test', senderId: 'PALM' },
  })
  const opened = await company.owner.call(orderingApi.openOrder, {
    body: { channel: 'own_delivery', customerName: 'Noor', phone: '050 111 2222', address: 'Villa 3' },
  })
  const params = { id: opened.id }
  await company.owner.call(orderingApi.addLines, {
    params,
    body: { lines: [{ menuItemId: menu.items.margherita, qty: 1_000 }], send: true },
  })
  await company.owner.call(orderingApi.addDiscount, {
    params,
    body: { kind: 'amount', value: 7, reason: 'test' },
  })
  const mine = () => board().then((b) => b.deliveries.find((d) => d.orderId === opened.id))
  const due = (await mine())?.toCollectFils as number
  expect(due % 25).toBe(0)
  await company.owner.call(channelsApi.assign, { params, body: { driverId: driver } })
  await cook(params.id)
  testOutbox.length = 0
  await company.owner.call(channelsApi.deliveryState, { params, body: { state: 'out' } })
  await t.drainEvents()
  await deliverOutbox(t.app.services)
  const link = (await mine())?.trackingUrl as string
  expect(link).toMatch(/^https?:\/\/.+\/track\/.+/)
  expect(testOutbox.find((m) => m.to.endsWith('501112222'))?.text).toContain(link)

  await company.owner.call(channelsApi.deliveryState, { params, body: { state: 'delivered' } })
  await company.owner.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 24_400 } })
  await company.owner.call(channelsApi.handInCash, {
    params: { id: driver },
    body: { countedFils: due, orderIds: [opened.id] },
  })
  expect((await company.owner.call(orderingApi.order, { params })).status).toBe('closed')
})

it('shows a driver their own deliveries only, and lets them change only those', async () => {
  const person = await t.person(company, 'driver')
  const mine = newId()
  await company.owner.call(channelsApi.saveDriver, {
    params: { id: mine },
    body: { name: 'Sami', userId: person.userId, expires: { rider_permit: '2027-06-01' } },
  })
  const first = (await order()).orderId as string
  const second = (await order()).orderId as string
  await company.owner.call(channelsApi.assign, { params: { id: first }, body: { driverId: mine } })
  await cook(first)
  await company.owner.call(channelsApi.assign, { params: { id: second }, body: { driverId: driver } })
  await cook(second)
  expect((await person.call(channelsApi.deliveries)).deliveries.map((d) => d.orderId)).toEqual([first])
  await failsWith(
    person.call(channelsApi.deliveryState, { params: { id: second }, body: { state: 'out' } }),
    'forbidden',
  )
  await failsWith(
    person.call(channelsApi.assign, { params: { id: second }, body: { driverId: mine } }),
    'forbidden',
  )
  await person.call(channelsApi.deliveryState, { params: { id: first }, body: { state: 'out' } })
  await failsWith(
    person.call(channelsApi.deliveryState, { params: { id: first }, body: { state: 'failed' } }),
    'delivery_reason',
  )
})

it('warns about papers that ran out or soon will, once', async () => {
  await t.app.worker.runDueSchedules()
  t.clock.advance({ days: 1 })
  await t.app.worker.runDueSchedules()
  const notices = await t.as(company, (ctx) =>
    ctx.tx
      .selectFrom('platform.notification')
      .select('kind')
      .where('kind', 'like', 'channels.%_expir%')
      .execute(),
  )
  expect(notices).toEqual([{ kind: 'channels.licence_expired' }])
})

it('sends nobody out without a rider permit in date, unless the branch drives cars', async () => {
  const rider = newId()
  const save = (expires: Record<string, string>) =>
    company.owner.call(channelsApi.saveDriver, { params: { id: rider }, body: { name: 'Rashid', expires } })
  const taken = await order()
  const params = { id: taken.orderId as string }
  const give = () => company.owner.call(channelsApi.assign, { params, body: { driverId: rider } })

  await save({})
  await failsWith(give(), 'driver_permit_missing')
  await save({ rider_permit: '2020-01-01' })
  await failsWith(give(), 'driver_permit_expired')
  expect((await board()).drivers.find((d) => d.id === rider)?.blocked).toBe('permit_expired')

  await company.owner.call(channelsApi.saveDriverRules, { body: { permitNeeded: false } })
  await give()
  await company.owner.call(channelsApi.saveDriverRules, { body: { permitNeeded: true } })
})

it('gives change out of a drawer, pays for trips and hours, and asks for proof when told to', async () => {
  t.clock.set('2027-01-10T08:00:00Z')
  const rider = newId()
  await company.owner.call(channelsApi.saveDriver, {
    params: { id: rider },
    body: {
      name: 'Nadia',
      payPerTripFils: 500,
      payPerHourFils: 1_200,
      expires: { rider_permit: '2027-06-01' },
    },
  })
  // Whatever drawer an earlier test left open.
  await company.owner
    .call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 24_400 } })
    .catch(() => {})
  const mine = async () => (await board()).drivers.find((d) => d.id === rider)
  const duty = (on: boolean) => company.owner.call(channelsApi.duty, { params: { id: rider }, body: { on } })
  await duty(true)
  await duty(true)
  expect((await mine())?.onDutySince).toBeTruthy()
  await company.owner.call(channelsApi.giveFloat, { params: { id: rider }, body: { amountFils: 5_000 } })
  expect((await mine())?.floatFils).toBe(5_000)

  const both = [(await order()).orderId as string, (await order()).orderId as string]
  for (const id of both) {
    await company.owner.call(channelsApi.assign, { params: { id }, body: { driverId: rider } })
    await cook(id)
  }
  await company.owner.call(channelsApi.leave, { params: { id: rider }, body: { orderIds: both } })
  await company.owner.call(channelsApi.saveDriverSettings, { body: { proofRequired: true } })
  const arrive = (id: string, proofName?: string) =>
    company.owner.call(channelsApi.deliveryState, {
      params: { id },
      body: { state: 'delivered', proofName },
    })
  await failsWith(arrive(both[0] as string), 'delivery_proof')
  t.clock.advance({ minutes: 30 })
  await arrive(both[0] as string, 'Security desk')
  await arrive(both[1] as string, 'Mr Ali')
  expect((await board()).deliveries.find((d) => d.orderId === both[0])?.proofName).toBe('Security desk')
  await company.owner.call(channelsApi.saveDriverSettings, { body: { proofRequired: false } })
  t.clock.advance({ minutes: 60 })
  await duty(false)

  // 90.00 collected and 50.00 of change come back together.
  const handed = await company.owner.call(channelsApi.handInCash, {
    params: { id: rider },
    body: { countedFils: 14_000, orderIds: both },
  })
  expect(handed).toEqual({ expectedFils: 14_000, differenceFils: 0 })
  expect(await mine()).toMatchObject({ floatFils: 0, cashToHandInFils: 0, onDutySince: null })

  // Two orders taken together are one trip; 90 minutes on duty.
  const pay = await company.owner.call(channelsApi.driverPay, {
    query: { from: '2027-01-09', to: '2027-01-31' },
  })
  expect(pay).toMatchObject([
    { name: 'Nadia', trips: 1, deliveries: 2, minutes: 90, tripFils: 500, hourFils: 1_800, totalFils: 2_300 },
  ])
})

it('keeps a driver with a lapsed vehicle registration at home', async () => {
  const lapsed = newId()
  await company.owner.call(channelsApi.saveDriver, {
    params: { id: lapsed },
    body: { name: 'Hamid', expires: { registration: '2026-01-01', rider_permit: '2027-06-01' } },
  })
  await failsWith(
    company.owner.call(channelsApi.assign, {
      params: { id: (await order()).orderId as string },
      body: { driverId: lapsed },
    }),
    'driver_registration_expired',
  )
})

it('flags food out for more than 30 minutes without temperature control, in the safety records', async () => {
  t.clock.set('2027-01-11T08:00:00Z')
  const rider = newId()
  await company.owner.call(channelsApi.saveDriver, {
    params: { id: rider },
    body: { name: 'Sami', expires: { rider_permit: '2027-06-01' } },
  })
  const run = async () => {
    const taken = await order()
    const params = { id: taken.orderId as string }
    await company.owner.call(channelsApi.assign, { params, body: { driverId: rider } })
    await cook(params.id)
    await company.owner.call(channelsApi.deliveryState, { params, body: { state: 'out' } })
    t.clock.advance({ minutes: 31 })
    const out = (await board()).deliveries.find((d) => d.orderId === params.id)
    await company.owner.call(channelsApi.deliveryState, { params, body: { state: 'delivered' } })
    await t.drainEvents()
    return out?.overTime
  }
  const records = async () =>
    (
      await company.owner.call(complianceApi.records, {
        query: { from: '2027-01-11', to: '2027-01-11', kind: 'delivery' },
      })
    ).entries
  expect(await run()).toBe(true)
  expect(await records()).toMatchObject([{ problem: 'too_long', result: 'fail' }])
  await company.owner.call(channelsApi.saveDriverRules, {
    body: { permitNeeded: true, temperatureControlled: true },
  })
  expect(await run()).toBe(false)
  expect(await records()).toHaveLength(1)
})

it('keeps riders off the road at midday in summer unless they agreed', async () => {
  t.clock.set('2027-07-10T13:00:00+04:00')
  const summer = await t.company()
  await registerForVat(summer)
  const theirMenu = await seedMenu(t, summer)
  const theirApp = await seedApp(summer, { mode: 'by_hand' })
  const rider = newId()
  const save = (middayConsentOn?: string) =>
    summer.owner.call(channelsApi.saveDriver, {
      params: { id: rider },
      body: {
        name: 'Imran',
        expires: { licence: '2028-01-01', rider_permit: '2028-01-01' },
        ...(middayConsentOn ? { middayConsentOn } : {}),
      },
    })
  await save()
  const { order: taken } = await summer.owner.call(channelsApi.typeOrder, {
    body: {
      appId: theirApp.id,
      code: 'MIDDAY',
      ownDelivery: true,
      address: 'Villa 1',
      lines: [{ menuItemId: theirMenu.items.margherita, qty: 1 }],
    },
  })
  const give = () =>
    summer.owner.call(channelsApi.assign, {
      params: { id: taken.orderId as string },
      body: { driverId: rider },
    })
  await failsWith(give(), 'driver_midday_ban')
  // Agreeing last summer does not carry over.
  await save('2026-07-01')
  await failsWith(give(), 'driver_midday_ban')
  await save('2027-06-20')
  await give()
  // Taken back, they are not sent out either.
  await summer.owner.call(channelsApi.saveDriver, {
    params: { id: rider },
    body: {
      name: 'Imran',
      expires: { licence: '2028-01-01', rider_permit: '2028-01-01' },
      middayConsentOn: null,
    },
  })
  await failsWith(
    summer.owner.call(channelsApi.deliveryState, {
      params: { id: taken.orderId as string },
      body: { state: 'out' },
    }),
    'driver_midday_ban',
  )
})

it('sends no vehicle without a food transport permit, where the branch moves food in its own vehicles', async () => {
  // Earlier tests moved the clock past the sign-in.
  t.clock.set('2027-01-01T16:00:00Z')
  const van = newId()
  await company.owner.call(channelsApi.saveDriver, {
    params: { id: van },
    body: {
      name: 'Van driver',
      plate: 'D 12345',
      expires: { licence: '2028-01-01', rider_permit: '2028-01-01' },
    },
  })
  const taken = await order()
  const give = () =>
    company.owner.call(channelsApi.assign, {
      params: { id: taken.orderId as string },
      body: { driverId: van },
    })
  const listed = async () => (await board()).drivers.find((d) => d.id === van)
  expect((await listed())?.blocked).toBeNull()

  await company.owner.call(complianceApi.saveAnswers, { body: { answers: { food_vehicle: true } } })
  await failsWith(give(), 'driver_vehicle_permit')
  expect((await listed())?.blocked).toBe('vehicle_permit')

  const permit = await company.owner.call(complianceApi.addItem, {
    body: { ruleKey: 'vehicle_permit_dxb', holderName: 'd12345' },
  })
  await company.owner.call(complianceApi.addRecord, {
    params: { id: permit.id },
    body: { expiresOn: '2028-01-01' },
  })
  expect((await listed())?.blocked).toBeNull()
  await give()
})

it('lets no driver leave with food still cooking unless they say so on purpose', async () => {
  const orderId = (await order()).orderId as string
  await company.owner.call(channelsApi.assign, { params: { id: orderId }, body: { driverId: driver } })
  const move = (state: 'out' | 'delivered', anyway?: boolean) =>
    company.owner.call(channelsApi.deliveryState, { params: { id: orderId }, body: { state, anyway } })
  for (const state of ['out', 'delivered'] as const) {
    await expect(move(state)).rejects.toMatchObject({
      code: 'food_not_ready',
      details: { dishes: expect.stringContaining('Margherita') },
    })
  }
  await expect(
    company.owner.call(channelsApi.leave, { params: { id: driver }, body: { orderIds: [orderId] } }),
  ).rejects.toMatchObject({ code: 'food_not_ready' })
  const tickets = async () =>
    (await company.owner.call(orderingApi.kitchen, { query: {} })).tickets.filter(
      (x) => x.orderId === orderId,
    )
  const before = (await tickets()).map((x) => x.state)

  await move('out', true)
  // Nothing is said to be cooked that nobody cooked, and the kitchen still has it on its screen.
  expect((await tickets()).map((x) => x.state)).toEqual(before)
  expect((await board()).deliveries.find((d) => d.orderId === orderId)).toMatchObject({
    state: 'out',
    foodReady: false,
  })
  const told = await t.as(company, (ctx) =>
    ctx.tx
      .selectFrom('platform.notification')
      .select('kind')
      .where('kind', '=', 'channels.left_before_ready')
      .execute(),
  )
  expect(told).toHaveLength(1)
  // Having left, handing it over asks nothing more.
  await move('delivered')
})

it('keeps the reason a delivery failed where the driver and the office see it', async () => {
  const orderId = (await order()).orderId as string
  await company.owner.call(channelsApi.assign, { params: { id: orderId }, body: { driverId: driver } })
  await company.owner.call(channelsApi.deliveryState, {
    params: { id: orderId },
    body: { state: 'out', anyway: true },
  })
  await company.owner.call(channelsApi.deliveryState, {
    params: { id: orderId },
    body: { state: 'failed', reason: 'Nobody answered the door' },
  })
  expect((await board()).deliveries.find((d) => d.orderId === orderId)).toMatchObject({
    state: 'failed',
    reason: 'Nobody answered the door',
  })
})
