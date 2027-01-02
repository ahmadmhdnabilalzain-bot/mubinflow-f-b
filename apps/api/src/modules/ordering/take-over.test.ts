import type { AddressInfo } from 'node:net'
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
async function till(name: string, pin: string, kind: 'till' | 'waiter' = 'till', who = `Person at ${name}`) {
  const cashier = await t.person(company, 'cashier', { name: who, pin })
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

    const { baskets: taken } = await spare.screen.call(devicesApi.takeOverDevice, {
      body: { deviceId: dead.id, holder: holderB, pin: '2222' },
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
    // The same taps sent again, from anywhere, add nothing: their ids were taken over with them.
    const after = await spare.screen.call(orderingApi.addLines, {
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
    const { baskets: taken } = await spare.screen.call(devicesApi.takeOverDevice, {
      body: { deviceId: dead.id, holder: holderB, pin: '2222' },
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
    const { baskets: taken } = await spare.screen.call(devicesApi.takeOverDevice, {
      body: { deviceId: dead.id, holder: holderB, pin: '2222' },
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

    const { moved } = await spare.screen.call(devicesApi.takeOverDevice, {
      body: { deviceId: dead.id, holder: holderB, pin: '2222' },
    })
    expect(moved).toEqual(['Card machine', 'Counter'])
    const { peripherals } = await company.owner.call(devicesApi.hardware, {})
    const byId = (id: string) => peripherals.find((p) => p.id === id)
    expect(byId(counter.id)?.routes[0]?.tillIds).toEqual([spare.id])
    expect(byId(terminal.id)?.tillId).toBe(spare.id)
    expect(byId(theirs.id)?.routes[0]?.tillIds).toEqual([other.id])
  })

  it('disconnects the broken till at once: its sign-in and its pairing are refused', async () => {
    const dead = await till('Front till', '1111')
    const spare = await till('Spare till', '2222')
    await expect(dead.screen.call(identityApi.me)).resolves.toBeTruthy()
    await spare.screen.call(devicesApi.takeOverDevice, {
      body: { deviceId: dead.id, holder: holderB, pin: '2222' },
    })

    // Whoever was signed in on it.
    await expect(dead.screen.call(identityApi.me)).rejects.toMatchObject({ status: 401 })
    await expect(
      dead.screen.call(orderingApi.openOrder, { body: { channel: 'counter' } }),
    ).rejects.toMatchObject({ status: 401 })
    // And the device's own token, with which the next person would sign in.
    const device = new Client(t.app, {
      deviceToken: dead.screen.deviceToken ?? '',
      branchId: company.branchId,
    })
    await expect(device.call(identityApi.deviceStaff)).rejects.toMatchObject({ status: 401 })
    expect((await company.owner.call(identityApi.listDevices)).map((d) => d.id)).not.toContain(dead.id)
    // Nobody else is touched.
    await expect(spare.screen.call(identityApi.me)).resolves.toBeTruthy()
  })

  it('closes the line the broken till already has open, so it hears nothing more', async () => {
    const dead = await till('Front till', '1111')
    const spare = await till('Spare till', '2222')
    await t.app.services.live.start()
    await t.app.http.listen({ port: 0, host: '127.0.0.1' })
    const { port } = t.app.http.server.address() as AddressInfo
    // Node's WebSocket takes headers in this place; the type of the browser's does not say so.
    const line = new WebSocket(`ws://127.0.0.1:${port}/api/live`, {
      headers: { 'x-device-token': dead.screen.deviceToken },
    } as unknown as string[])
    await new Promise((resolve) => line.addEventListener('message', resolve, { once: true }))
    const closed = new Promise<number>((resolve) =>
      line.addEventListener('close', (event) => resolve(event.code), { once: true }),
    )
    await spare.screen.call(devicesApi.takeOverDevice, {
      body: { deviceId: dead.id, holder: holderB, pin: '2222' },
    })
    expect(await closed).toBe(4401)
  })

  it('asks for the PIN of somebody who takes money, and tells the managers who signed out what', async () => {
    const dead = await till('Front till', '1111')
    const spare = await till('Spare till', '2222')
    await t.person(company, 'kitchen', { pin: '5555' })
    const end = (pin?: string) =>
      spare.screen.call(devicesApi.takeOverDevice, {
        body: { deviceId: dead.id, holder: holderB, ...(pin ? { pin } : {}) },
      })
    await expect(end()).rejects.toMatchObject({ code: 'take_over_pin' })
    // A cook takes no money.
    await expect(end('5555')).rejects.toMatchObject({ code: 'take_over_pin' })
    await expect(dead.screen.call(identityApi.me)).resolves.toBeTruthy()
    await end('1111')
    const { items } = await company.owner.call(identityApi.listNotifications, { query: {} })
    expect(items.find((n) => n.kind === 'devices.till_taken_over')?.params).toEqual({
      who: 'Person at Front till',
      device: 'Front till',
      by: 'Spare till',
    })
  })

  it('needs a manager for a second take-over of the same till within ten minutes', async () => {
    const dead = await till('Front till', '1111')
    const spare = await till('Spare till', '2222')
    await t.person(company, 'manager', { pin: '9999' })
    const end = (from: Client, deviceId: string, pin: string) =>
      from.call(devicesApi.takeOverDevice, { body: { deviceId, holder: holderB, pin } })
    await end(spare.screen, dead.id, '2222')
    // Connected again under its old name, and taken over at once once more.
    t.clock.advance({ minutes: 3 })
    const again = await till('Front till', '3333', 'till', 'Hana')
    await expect(end(spare.screen, again.id, '2222')).rejects.toMatchObject({ code: 'take_over_manager' })
    // Nor may the broken one's double end the till that has just taken over.
    await expect(end(again.screen, spare.id, '3333')).rejects.toMatchObject({ code: 'take_over_manager' })
    await end(spare.screen, again.id, '9999')
    t.clock.advance({ minutes: 11 })
    const later = await till('Front till', '4444', 'till', 'Yusuf')
    await end(spare.screen, later.id, '2222')
  })

  it('asks for a screen in the branch, a till for hardware, and somebody who takes money to end a till', async () => {
    const dead = await till('Front till', '1111')
    const tablet = await till('Waiter tablet', '2222', 'waiter')
    await addPrinter(company.owner, 'Counter', '192.168.1.60', {
      routes: [{ ...route('receipt'), tillIds: [dead.id] }],
    })
    const end = (from: Client) =>
      from.call(devicesApi.takeOverDevice, { body: { deviceId: dead.id, holder: holderB, pin: '2222' } })
    // The office, and a tablet that could not take the printer.
    await expect(end(company.owner)).rejects.toMatchObject({ code: 'take_over_on_a_till' })
    await expect(end(tablet.screen)).rejects.toMatchObject({ code: 'take_over_on_a_till' })
    await expect(end(dead.screen)).rejects.toMatchObject({ code: 'take_over_on_a_till' })
    const chef = await t.person(company, 'kitchen')
    await expect(end(chef)).rejects.toMatchObject({ code: 'forbidden' })
    await expect(dead.screen.call(identityApi.me)).resolves.toBeTruthy()
  })
})
