import { channelsApi, inboxApi, ledgerApi, orderingApi, paymentsApi } from '@mubinflow/contracts'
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

it('gives an order to a driver, who takes it out and delivers it', async () => {
  const taken = await order()
  const orderId = taken.orderId as string
  await failsWith(
    company.owner.call(channelsApi.assign, { params: { id: orderId }, body: { driverId: other } }),
    'driver_licence_expired',
  )
  await company.owner.call(channelsApi.assign, { params: { id: orderId }, body: { driverId: driver } })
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
  await company.owner.call(channelsApi.assign, { params: { id: second }, body: { driverId: driver } })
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
