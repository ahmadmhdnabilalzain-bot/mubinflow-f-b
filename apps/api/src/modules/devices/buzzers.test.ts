import { createServer, type Server } from 'node:net'
import { devicesApi, orderingApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startBridge } from '../../../test/devices-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'

/** A guest takes a buzzer at the counter, and it rings when the kitchen or bar has their things ready. */

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let bridge: Awaited<ReturnType<typeof startBridge>>
let box: Server
/** What the transmitter was sent, one entry for each call. */
const heard: string[] = []

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  menu = await seedMenu(t, company)
  await t.app.http.listen({ port: 0, host: '127.0.0.1' })
  box = createServer((socket) => socket.on('data', (data) => heard.push(data.toString())))
  await new Promise<void>((resolve) => box.listen(0, '127.0.0.1', resolve))
  bridge = await startBridge(t.app, company.owner, company.branchId)
})
afterAll(async () => {
  bridge.close()
  box.close()
  await t.close()
})

const ring = async () => {
  await t.drainEvents()
  await bridge.work()
}

const sale = async (number: number) => {
  const order = await company.owner.call(orderingApi.openOrder, { body: { channel: 'counter' } })
  await company.owner.call(devicesApi.giveBuzzer, { params: { id: order.id }, body: { number } })
  await company.owner.call(orderingApi.addLines, {
    params: { id: order.id },
    body: { lines: [{ menuItemId: menu.items.latte, qty: 1_000 }], send: true },
  })
  return order
}

const ready = async (orderId: string) => {
  await t.drainEvents()
  const board = await company.owner.call(orderingApi.kitchen, { query: {} })
  for (const ticket of board.tickets.filter((x) => x.orderId === orderId)) {
    for (const from of ['new', 'preparing'] as const) {
      await company.owner.call(orderingApi.bumpTicket, { params: { id: ticket.id }, body: { from } })
    }
  }
}

describe('guest buzzers', () => {
  it('are offered only where there is a transmitter', async () => {
    expect(await company.owner.call(devicesApi.buzzers, {})).toEqual({ available: false })
    await expect(company.owner.call(devicesApi.ringBuzzer, { body: { number: 4 } })).rejects.toMatchObject({
      code: 'no_transmitter',
    })
    await company.owner.call(devicesApi.addPeripheral, {
      body: {
        kind: 'pager',
        name: 'Buzzers',
        connection: 'network',
        address: `127.0.0.1:${(box.address() as { port: number }).port}`,
      },
    })
    expect(await company.owner.call(devicesApi.buzzers, {})).toEqual({ available: true })
  })

  it('ring when the order is ready, and only the one last handed out', async () => {
    const first = await sale(7)
    const second = await sale(7)
    await ready(first.id)
    await ring()
    expect(heard).toEqual([])
    await ready(second.id)
    await ring()
    await ring()
    expect(heard).toEqual(['7\r\n'])
    await company.owner.call(devicesApi.ringBuzzer, { body: { number: 7 } })
    await ring()
    expect(heard).toEqual(['7\r\n', '7\r\n'])
  })
})
