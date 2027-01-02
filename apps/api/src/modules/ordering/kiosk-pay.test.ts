import {
  guestOrderingApi as api,
  devicesApi,
  identityApi,
  orderingApi,
  phoneOrderApi,
} from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { openBill } from '../../../test/guest-fixture.ts'
import { Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { payOnline, useTestGateway } from '../../../test/payments-fixture.ts'

/** Paying where you order: a kiosk shows the code of the bill, and drives a card machine of its own if it has one. */

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let kiosk: Client
let tablet: string

beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const pair = async (name: string, kind: 'waiter' | 'bridge') => {
  const { pairingCode, device } = await company.owner.call(identityApi.createDevice, {
    body: { name, kind },
    branchId: company.branchId,
  })
  const { deviceToken } = await t.anonymous().call(identityApi.pairDevice, { body: { code: pairingCode } })
  return { id: device.id, deviceToken }
}

beforeEach(async () => {
  company = await t.company()
  menu = await seedMenu(t, company)
  await useTestGateway(company)
  await company.owner.call(api.saveSettings, {
    body: { tableCheck: 'none', defaultMode: 'order', areaModes: {}, callWaiter: true, kioskPayFirst: true },
  })
  const device = await pair('Lobby tablet', 'waiter')
  tablet = device.id
  const response = await t.app.http.inject({
    method: 'POST',
    url: '/api/guest/kiosk',
    headers: { 'x-device-token': device.deviceToken },
  })
  const token = response.cookies.find((c) => c.name === 'mf_guest')?.value ?? ''
  kiosk = new Client(t.app, { token })
})

const order = () =>
  kiosk.call(api.send, {
    body: {
      lines: [
        { menuItemId: menu.items.latte, qty: 1_000, options: [{ optionId: menu.options['Full fat'] ?? '' }] },
      ],
      name: 'Sami',
    },
  })
const bill = () => kiosk.call(api.kioskBill)
const tickets = async () => (await company.owner.call(orderingApi.kitchen, { query: {} })).tickets
const terminal = (name: string, tillId: string | null) =>
  company.owner.call(devicesApi.addPeripheral, {
    body: { kind: 'terminal', name, connection: 'test', provider: 'test', routes: [], tillId },
  })

describe('a kiosk order', () => {
  it('shows the code of its bill, and the kitchen starts when the guest has paid on their phone', async () => {
    await order()
    const shown = await bill()
    expect(shown).toMatchObject({ state: 'open', openFils: 2_000, machine: false })
    expect(await tickets()).toEqual([])

    const token = shown.url?.split('/bill/')[1] ?? ''
    // An order that waits for its money is paid whole.
    await expect(t.anonymous().call(phoneOrderApi.bill, { params: { token } })).resolves.not.toHaveProperty(
      'oneBill',
    )
    const phone = await openBill(t, token)
    const { payUrl } = await phone.call(phoneOrderApi.payBill, {
      body: { tipFils: 0, language: 'en', amountFils: 500 },
    })
    await payOnline(t, payUrl)
    await t.drainEvents()

    await expect(bill()).resolves.toMatchObject({ state: 'paid' })
    expect(await tickets()).toHaveLength(1)
  })

  it('never sends an amount to a card machine that is not its own', async () => {
    await terminal('Cashier', null)
    await order()
    await expect(bill()).resolves.toMatchObject({ machine: false })
    await expect(kiosk.call(api.kioskCard)).rejects.toMatchObject({ code: 'no_terminal' })
  })

  it('charges its own card machine once, and releases the order when the machine approves', async () => {
    await terminal('At the tablet', tablet)
    const bridge = new Client(t.app, { deviceToken: (await pair('PC', 'bridge')).deviceToken })
    await order()
    await expect(bill()).resolves.toMatchObject({ machine: true })
    await kiosk.call(api.kioskCard)
    await kiosk.call(api.kioskCard)
    await expect(bill()).resolves.toMatchObject({ state: 'card' })

    const { jobs } = await bridge.call(devicesApi.bridgeJobs)
    expect(jobs).toMatchObject([{ kind: 'terminal_sale', amountFils: 2_000 }])
    await bridge.call(devicesApi.bridgeResult, {
      params: { id: jobs[0]?.id ?? '' },
      body: { result: 'approved' },
    })
    await t.drainEvents()

    await expect(bill()).resolves.toMatchObject({ state: 'paid' })
    expect(await tickets()).toHaveLength(1)
    const money = await t.as(company, (ctx) =>
      ctx.tx.selectFrom('payments.payment').select(['method', 'amountFils']).execute(),
    )
    expect(money).toEqual([{ method: 'card', amountFils: 2_000 }])
  })

  it('says declined and lets the guest try again; a lost answer goes to the staff', async () => {
    await terminal('At the tablet', tablet)
    const bridge = new Client(t.app, { deviceToken: (await pair('PC', 'bridge')).deviceToken })
    await order()
    const answer = async (result: 'declined' | 'unsure') => {
      const { jobs } = await bridge.call(devicesApi.bridgeJobs)
      await bridge.call(devicesApi.bridgeResult, { params: { id: jobs[0]?.id ?? '' }, body: { result } })
      await t.drainEvents()
    }
    await kiosk.call(api.kioskCard)
    await answer('declined')
    await expect(bill()).resolves.toMatchObject({ state: 'declined', openFils: 2_000 })
    // The second try comes later. At the same instant, which try is the latest would be a toss-up.
    t.clock.advance({ seconds: 5 })
    await kiosk.call(api.kioskCard)
    await answer('unsure')
    await expect(bill()).resolves.toMatchObject({ state: 'ask_staff' })
    await expect(kiosk.call(api.kioskCard)).rejects.toMatchObject({ code: 'ask_staff' })
  })
})
