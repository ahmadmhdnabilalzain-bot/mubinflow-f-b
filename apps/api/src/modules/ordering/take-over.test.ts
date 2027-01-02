import { devicesApi, identityApi, orderingApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { addPrinter, route } from '../../../test/devices-fixture.ts'
import { Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'

/** A till breaks in the middle of service and a spare one carries on. */

let t: TestApp
let company: TestCompany
let menu: SeededMenu

beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())
beforeEach(async () => {
  t.clock.set('2027-01-01T08:00:00Z')
  company = await t.company()
  menu = await seedMenu(t, company)
})

/** A paired till with a cashier signed in on it. */
async function till(name: string, pin: string, kind: 'till' | 'waiter' = 'till') {
  const cashier = await t.person(company, 'cashier', { name: `Person at ${name}`, pin })
  const { device, pairingCode } = await company.owner.call(identityApi.createDevice, {
    body: { name, kind },
  })
  const screen = new Client(t.app)
  screen.deviceToken = (
    await screen.call(identityApi.pairDevice, { body: { code: pairingCode } })
  ).deviceToken
  screen.token = (await screen.call(identityApi.pinLogin, { body: { userId: cashier.userId, pin } })).token
  screen.branchId = company.branchId
  return { id: device.id, screen }
}

const holderA = crypto.randomUUID()
const holderB = crypto.randomUUID()

const typed = (key: string) => [{ key, menuItemId: menu.items.latte, qty: 2_000, note: 'No sugar', seat: 1 }]

describe('a spare till taking over', () => {
  it('gets the items typed and not sent, and they go on the order once', async () => {
    const dead = await till('Front till', '1111')
    const spare = await till('Spare till', '2222')
    const order = await dead.screen.call(orderingApi.openOrder, { body: { channel: 'counter' } })
    const key = crypto.randomUUID()
    await dead.screen.call(orderingApi.noteUnsent, {
      params: { id: order.id },
      body: { holder: holderA, items: 2, lines: typed(key) },
    })
    expect(await spare.screen.call(orderingApi.unsentByDevice, {})).toEqual([
      { deviceId: dead.id, orders: 1, items: 2 },
    ])

    const taken = await spare.screen.call(orderingApi.takeOverUnsent, {
      body: { deviceId: dead.id, holder: holderB },
    })
    expect(taken).toEqual([
      { orderId: order.id, lines: [expect.objectContaining({ key, qty: 2_000, note: 'No sugar', seat: 1 })] },
    ])
    expect((await spare.screen.call(orderingApi.order, { params: { id: order.id } })).unsent).toEqual([
      expect.objectContaining({ holder: holderB, by: 'Person at Spare till', items: 2 }),
    ])

    await spare.screen.call(orderingApi.addLines, {
      params: { id: order.id },
      body: { lines: taken[0]?.lines ?? [], send: true },
    })
    // The broken till comes back and sends what it still holds: nothing is added a second time.
    const after = await dead.screen.call(orderingApi.addLines, {
      params: { id: order.id },
      body: { lines: typed(key), send: true },
    })
    expect(after.lines).toHaveLength(1)
    expect(after.lines[0]?.qty).toBe(2_000)
  })

  it('carries the sale on the counter screen over too', async () => {
    const dead = await till('Front till', '1111')
    const spare = await till('Spare till', '2222')
    const note = (items: number) =>
      dead.screen.call(orderingApi.noteCounterUnsent, {
        body: { holder: holderA, items, lines: items ? typed(crypto.randomUUID()) : [] },
      })
    await note(2)
    await note(0)
    expect(await spare.screen.call(orderingApi.unsentByDevice, {})).toEqual([])
    await note(2)
    await note(2)
    const taken = await spare.screen.call(orderingApi.takeOverUnsent, {
      body: { deviceId: dead.id, holder: holderB },
    })
    expect(taken).toEqual([
      { orderId: null, lines: [expect.objectContaining({ menuItemId: menu.items.latte })] },
    ])
    expect(await spare.screen.call(orderingApi.unsentByDevice, {})).toEqual([
      { deviceId: spare.id, orders: 1, items: 2 },
    ])
  })

  it('leaves alone an order that is over', async () => {
    const dead = await till('Front till', '1111')
    const spare = await till('Spare till', '2222')
    const order = await dead.screen.call(orderingApi.openOrder, { body: { channel: 'counter' } })
    await dead.screen.call(orderingApi.noteUnsent, {
      params: { id: order.id },
      body: { holder: holderA, items: 2, lines: typed(crypto.randomUUID()) },
    })
    await company.owner.call(orderingApi.cancelOrder, { params: { id: order.id }, body: { reason: 'Left' } })
    const taken = await spare.screen.call(orderingApi.takeOverUnsent, {
      body: { deviceId: dead.id, holder: holderB },
    })
    expect(taken).toEqual([])
  })

  it('gets the printers, drawer and card terminal that were set up for the broken one', async () => {
    const dead = await till('Front till', '1111')
    const other = await till('Bar till', '3333')
    const spare = await till('Spare till', '2222')
    const counter = await addPrinter(company.owner, 'Counter', '192.168.1.60', {
      drawer: true,
      routes: [{ ...route('receipt'), tillIds: [dead.id] }, route('report')],
    })
    const terminal = await company.owner.call(devicesApi.addPeripheral, {
      body: {
        kind: 'terminal',
        name: 'Card machine',
        connection: 'test',
        provider: 'test',
        tillId: dead.id,
      },
    })
    const theirs = await addPrinter(company.owner, 'Bar counter', '192.168.1.61', {
      routes: [{ ...route('receipt'), tillIds: [other.id] }],
    })

    const listed = await spare.screen.call(devicesApi.replaceable, {})
    expect(listed.find((d) => d.id === dead.id)?.hardware).toEqual(['Card machine', 'Counter'])
    expect(listed.map((d) => d.id)).not.toContain(spare.id)

    const { moved } = await spare.screen.call(devicesApi.takeOverHardware, { body: { deviceId: dead.id } })
    expect(moved).toEqual(['Card machine', 'Counter'])
    const { peripherals } = await company.owner.call(devicesApi.hardware, {})
    const byId = (id: string) => peripherals.find((p) => p.id === id)
    expect(byId(counter.id)?.routes[0]?.tillIds).toEqual([spare.id])
    expect(byId(terminal.id)?.tillId).toBe(spare.id)
    expect(byId(theirs.id)?.routes[0]?.tillIds).toEqual([other.id])
  })

  it('moves hardware only to a till, and only for somebody who takes money', async () => {
    const dead = await till('Front till', '1111')
    const tablet = await till('Waiter tablet', '2222', 'waiter')
    await expect(
      tablet.screen.call(devicesApi.takeOverHardware, { body: { deviceId: dead.id } }),
    ).rejects.toMatchObject({ code: 'take_over_on_a_till' })
    await expect(
      company.owner.call(devicesApi.takeOverHardware, { body: { deviceId: dead.id } }),
    ).rejects.toMatchObject({ code: 'take_over_on_a_till' })
    const chef = await t.person(company, 'kitchen')
    await expect(
      chef.call(devicesApi.takeOverHardware, { body: { deviceId: dead.id } }),
    ).rejects.toMatchObject({ code: 'forbidden' })
  })
})
