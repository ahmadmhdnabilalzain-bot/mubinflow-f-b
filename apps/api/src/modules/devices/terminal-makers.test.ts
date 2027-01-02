import { devicesApi, identityApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { startTerminalPayment } from './index.ts'

/** A card machine set up with the venue's own account: what is kept, what is shown and what the bridge is told. */

let t: TestApp
let company: TestCompany

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
})
afterAll(() => t.close())

const adyen = (fields: Record<string, string>) => ({
  kind: 'terminal' as const,
  name: 'Front',
  connection: 'network' as const,
  provider: 'adyen',
  fields,
  testMode: true,
  routes: [],
})
const FIELDS = { merchantAccount: 'PalmKitchen', apiKey: 'secret-key-1', deviceId: 'V400m-1', region: 'eu' }

describe('a card machine of a maker', () => {
  it('offers every maker, and needs no address for one reached through its service', async () => {
    const { makers } = await company.owner.call(devicesApi.hardware)
    expect(makers.map((m) => m.id)).toEqual(expect.arrayContaining(['adyen', 'stripe', 'tap', 'test']))
    expect(makers.find((m) => m.id === 'adyen')).toMatchObject({ confirmed: false, reach: 'cloud' })
  })

  it('never shows a secret again, keeps it when left empty, and gives it only to the bridge', async () => {
    const added = await company.owner.call(devicesApi.addPeripheral, { body: adyen(FIELDS) })
    expect(added.fields).toEqual({ merchantAccount: 'PalmKitchen', deviceId: 'V400m-1', region: 'eu' })
    expect(added.saved).toEqual(['apiKey'])
    expect(JSON.stringify(await company.owner.call(devicesApi.hardware))).not.toContain('secret-key-1')
    const row = await t.as(company, (ctx) =>
      ctx.tx
        .selectFrom('devices.peripheral')
        .select('fields')
        .where('id', '=', added.id)
        .executeTakeFirstOrThrow(),
    )
    expect(JSON.stringify(row.fields)).not.toContain('secret-key-1')

    await company.owner.call(devicesApi.updatePeripheral, {
      params: { id: added.id },
      body: adyen({ ...FIELDS, apiKey: '' }),
    })

    const { pairingCode } = await company.owner.call(identityApi.createDevice, {
      body: { name: 'Back office PC', kind: 'bridge' },
      branchId: company.branchId,
    })
    const { deviceToken } = await t.anonymous().call(identityApi.pairDevice, { body: { code: pairingCode } })
    await t.as(company, (ctx) => startTerminalPayment(ctx, { attemptId: newId(), amountFils: 500 }))
    const { jobs } = await new Client(t.app, { deviceToken }).call(devicesApi.bridgeJobs)
    expect(jobs).toMatchObject([{ fields: FIELDS, testMode: true }])
  })

  it('refuses a maker it does not know and a field left out', async () => {
    await expect(
      company.owner.call(devicesApi.addPeripheral, { body: { ...adyen(FIELDS), provider: 'ngenius' } }),
    ).rejects.toMatchObject({ code: 'provider_needed' })
    await expect(
      company.owner.call(devicesApi.addPeripheral, { body: adyen({ ...FIELDS, deviceId: '' }) }),
    ).rejects.toMatchObject({ code: 'terminal_field_needed' })
  })
})
