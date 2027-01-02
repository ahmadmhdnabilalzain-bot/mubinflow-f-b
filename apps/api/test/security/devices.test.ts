import { devicesApi, identityApi, type PeripheralInput } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { isPortAddress, isPrinterName } from '../../../bridge/src/address.ts'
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
  routes: [],
  ...more,
})

const add = (more: Partial<PeripheralInput>) =>
  company.owner.call(devicesApi.addPeripheral, { body: device(more), branchId: company.branchId })

// What the venue PC would read, write or run. A person who may set up devices must not reach more than a device.
const NOT_PORTS = ['COM1 & calc', 'COM1|calc', '/etc/passwd', '/dev/../etc/passwd', 'C:\\boot.ini', '-F/tmp/x']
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
    } finally {
      t.app.services.config.env = 'test'
    }
  })
})
