import { devicesApi, identityApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { addPrinter, route } from '../../../test/devices-fixture.ts'
import { Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'

/** Any phone stands in for a till, by a manager's PIN, and stops being one when the till is back. */

let t: TestApp
let company: TestCompany

beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())
beforeEach(async () => {
  t.clock.set('2027-01-01T08:00:00Z')
  company = await t.company()
  await t.person(company, 'manager', { name: 'Mansour', pin: '9999' })
})

const pair = async (name: string, kind: 'till' | 'waiter') => {
  const { device, pairingCode } = await company.owner.call(identityApi.createDevice, {
    body: { name, kind },
  })
  const screen = new Client(t.app)
  screen.deviceToken = (
    await screen.call(identityApi.pairDevice, { body: { code: pairingCode } })
  ).deviceToken
  screen.branchId = company.branchId
  return { id: device.id, screen }
}

/** A till with its receipt printer, which prints for it alone. */
async function frontTill() {
  const front = await pair('Front till', 'till')
  await addPrinter(company.owner, 'Front printer', '192.168.1.50', {
    routes: [route('receipt', { tillIds: [front.id] })],
  })
  return front
}
const printerTills = async () =>
  (await company.owner.call(devicesApi.hardware)).peripherals.flatMap((p) =>
    p.routes.flatMap((r) => r.tillIds),
  )
/** Somebody's own phone: signed in, and paired to nothing. */
async function phone() {
  const person = await t.person(company, 'cashier', { name: 'Asha', pin: '1111' })
  return person
}
const signedIn = (answer: { token: string }) =>
  new Client(t.app, { token: answer.token, branchId: company.branchId })

describe('a phone as the spare till', () => {
  it('takes the broken till’s place, and gives it back', async () => {
    const front = await frontTill()
    const mine = await phone()
    await expect(
      mine.call(devicesApi.becomeSpare, { body: { deviceId: front.id, holder: newId(), pin: '1111' } }),
    ).rejects.toMatchObject({ code: 'spare_pin' })

    const made = await mine.call(devicesApi.becomeSpare, {
      body: { deviceId: front.id, holder: newId(), pin: '9999' },
    })
    expect(made.moved).toEqual(['Front printer'])
    const spare = signedIn(made)
    const me = await spare.call(identityApi.me)
    expect(me.device).toMatchObject({ kind: 'till', name: 'Spare for Front till' })
    expect(await printerTills()).toEqual([me.device?.id])
    // The broken till stays set up: it is coming back. Only its hardware is elsewhere.
    const devices = await company.owner.call(identityApi.listDevices)
    expect(devices.filter((d) => d.name === 'Front till')).toHaveLength(1)

    const open = await spare.call(devicesApi.spares)
    expect(open).toMatchObject([{ name: 'Spare for Front till', for: 'Front till', here: true }])
    await expect(
      spare.call(devicesApi.becomeSpare, { body: { deviceId: front.id, holder: newId(), pin: '9999' } }),
    ).rejects.toMatchObject({ code: 'spare_already' })

    await spare.call(devicesApi.endSpare, { params: { id: open[0]?.id ?? '' }, body: { pin: '9999' } })
    expect(await printerTills()).toEqual([front.id])
    await expect(spare.call(identityApi.me)).rejects.toMatchObject({ status: 401 })
    expect(await company.owner.call(devicesApi.spares)).toEqual([])
  })

  it('needs no broken till to be one, and a waiter’s screen is a waiter’s screen again afterwards', async () => {
    const tablet = await pair('Terrace tablet', 'waiter')
    const cashier = await t.person(company, 'cashier', { name: 'Omar', pin: '2222' })
    tablet.screen.token = (
      await tablet.screen.call(identityApi.pinLogin, { body: { userId: cashier.userId, pin: '2222' } })
    ).token
    await tablet.screen.call(devicesApi.becomeSpare, { body: { holder: newId(), pin: '9999' } })
    expect((await tablet.screen.call(identityApi.me)).device?.kind).toBe('till')
    const [spare] = await company.owner.call(devicesApi.spares)
    await tablet.screen.call(devicesApi.endSpare, {
      params: { id: spare?.id ?? '' },
      body: { pin: '9999' },
    })
    expect((await tablet.screen.call(identityApi.me)).device?.kind).toBe('waiter')
  })

  it('is not for a till that is set up already', async () => {
    const front = await frontTill()
    const other = await pair('Bar till', 'till')
    const cashier = await t.person(company, 'cashier', { name: 'Omar', pin: '2222' })
    other.screen.token = (
      await other.screen.call(identityApi.pinLogin, { body: { userId: cashier.userId, pin: '2222' } })
    ).token
    await expect(
      other.screen.call(devicesApi.becomeSpare, {
        body: { deviceId: front.id, holder: newId(), pin: '9999' },
      }),
    ).rejects.toMatchObject({ code: 'spare_on_a_till' })
  })
})
