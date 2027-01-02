import { devicesApi, identityApi, type PeripheralInput } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { isPortAddress, isPrinterName } from '../../../bridge/src/address.ts'
import { queue } from '../../src/modules/devices/application/jobs.ts'
import { Client, createTestApp, type TestApp, type TestCompany } from '../harness.ts'

let t: TestApp
let company: TestCompany

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
})
afterAll(() => t.close())

const device = (more: Partial<PeripheralInput>): PeripheralInput => ({
  kind: 'scale',
  name: 'Counter scale',
  connection: 'serial',
  address: 'COM3',
  bridgeId: null,
  widthDots: 576,
  cuts: true,
  drawer: false,
  spareId: null,
  tillId: null,
  provider: null,
  fields: {},
  testMode: false,
  routes: [],
  ...more,
})

const add = (more: Partial<PeripheralInput>) =>
  company.owner.call(devicesApi.addPeripheral, { body: device(more), branchId: company.branchId })

// What the venue PC would read, write or run. A person who may set up devices must not reach more than a device.
const NOT_PORTS = [
  'COM1 & calc',
  'COM1|calc',
  '/etc/passwd',
  '/dev/../etc/passwd',
  'C:\\boot.ini',
  '-F/tmp/x',
]
const PORTS = [
  'COM3',
  'LPT1',
  '/dev/ttyUSB0',
  '/dev/usb/lp0',
  '/dev/serial/by-id/usb-FTDI_FT232R-if00-port0',
  '/dev/cu.usbserial-110',
]

describe('the address of a device on the venue PC', () => {
  it('is a port, not a file and not a command', async () => {
    for (const address of NOT_PORTS) {
      await expect(add({ address }), address).rejects.toMatchObject({ code: 'device_address' })
      await expect(add({ address, connection: 'usb', kind: 'printer' }), address).rejects.toMatchObject({
        code: 'device_address',
      })
    }
    for (const address of PORTS) await add({ address, name: address.slice(0, 40) })
  })

  it('is judged the same by the bridge', () => {
    for (const address of NOT_PORTS) expect(isPortAddress(address), address).toBe(false)
    for (const address of PORTS) expect(isPortAddress(address), address).toBe(true)
  })

  it('takes a printer name, not an option', async () => {
    const printer = { kind: 'printer', connection: 'system' } as const
    for (const address of ['-d', 'Front\nDesk']) {
      await expect(add({ ...printer, address })).rejects.toMatchObject({ code: 'device_address' })
      expect(isPrinterName(address)).toBe(false)
    }
    await add({ ...printer, name: 'By name', address: 'EPSON TM-T20III (Kitchen)' })
    expect(isPrinterName('EPSON TM-T20III (Kitchen)')).toBe(true)
  })
})

describe('practice devices', () => {
  it('cannot be set up on a real server, where they would approve payments nobody made', async () => {
    t.app.services.config.env = 'production'
    try {
      await expect(
        add({ kind: 'terminal', connection: 'test', address: '', provider: 'test' }),
      ).rejects.toMatchObject({ code: 'test_device' })
      await expect(
        add({ kind: 'terminal', connection: 'network', address: '192.168.1.9', provider: 'test' }),
      ).rejects.toMatchObject({ code: 'test_device' })
      await expect(add({ connection: 'test', address: '' })).rejects.toMatchObject({ code: 'test_device' })
      // A maker's own test side approves test cards: the same thing by another door.
      const machine = { kind: 'terminal', connection: 'network', address: '192.168.1.9' } as const
      const key = { secretKey: 'sk_test_made_up', readerId: 'tmr_1' }
      await expect(add({ ...machine, provider: 'stripe', fields: key })).rejects.toMatchObject({
        code: 'test_device',
      })
      await expect(
        add({
          ...machine,
          provider: 'stripe',
          testMode: true,
          fields: { ...key, secretKey: 'sk_live_made_up' },
        }),
      ).rejects.toMatchObject({ code: 'test_device' })
    } finally {
      t.app.services.config.env = 'test'
    }
  })
})

describe('the print queue', () => {
  it('shows money papers only to those who handle money, and forgets no card payment', async () => {
    const printer = await add({
      kind: 'printer',
      connection: 'network',
      address: '192.168.1.40',
      name: 'Till',
    })
    const job = (kind: 'receipt' | 'report' | 'ticket' | 'terminal_sale') =>
      t.as(company, (ctx) =>
        queue(ctx, { peripheralId: printer.id, kind, title: kind, doc: { rows: [{ type: 'space' }] } }),
      )
    const receipt = await job('receipt')
    const report = await job('report')
    const ticket = await job('ticket')
    const sale = await job('terminal_sale')
    const kitchen = await t.person(company, 'kitchen', { branchId: company.branchId })

    const seen = await kitchen.call(devicesApi.jobs, { query: { show: 'recent' } })
    expect(seen.map((j) => j.kind)).toEqual(['ticket'])
    for (const id of [receipt, report]) {
      for (const call of [devicesApi.job, devicesApi.jobPicture, devicesApi.dismissJob]) {
        await expect(kitchen.call(call, { params: { id } })).rejects.toMatchObject({ status: 404 })
      }
      await expect(kitchen.call(devicesApi.retryJob, { params: { id }, body: {} })).rejects.toMatchObject({
        status: 404,
      })
    }
    await kitchen.call(devicesApi.job, { params: { id: ticket } })
    await expect(company.owner.call(devicesApi.dismissJob, { params: { id: sale } })).rejects.toMatchObject({
      status: 404,
    })
    expect((await company.owner.call(devicesApi.jobs, { query: { show: 'recent' } })).length).toBe(3)
  })
})

describe('a device that nobody signs in on', () => {
  const token = async (kind: 'bridge' | 'customer_display' | 'till') => {
    const { pairingCode } = await company.owner.call(identityApi.createDevice, {
      body: { name: kind, kind },
      branchId: company.branchId,
    })
    return (await t.anonymous().call(identityApi.pairDevice, { body: { code: pairingCode } })).deviceToken
  }

  it('is not told who works here and takes nobody’s PIN', async () => {
    const waiter = await t.person(company, 'waiter', { pin: '4826', branchId: company.branchId })
    const signIn = async (deviceToken: string) =>
      new Client(t.app, { deviceToken }).call(identityApi.pinLogin, {
        body: { userId: waiter.userId, pin: '4826' },
      })
    const staff = async (deviceToken: string) =>
      new Client(t.app, { deviceToken }).call(identityApi.deviceStaff)
    const till = await token('till')
    expect(await staff(till)).toContainEqual(expect.objectContaining({ id: waiter.userId }))
    await signIn(till)
    for (const kind of ['bridge', 'customer_display'] as const) {
      const other = await token(kind)
      expect(await staff(other)).toEqual([])
      await expect(signIn(other)).rejects.toMatchObject({ code: 'wrong_pin' })
    }
  })
})
