import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { devicesApi, identityApi, upkeepApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'

/** Lines other modules put on the health page: printers, the computer that prints, and messages. */
const directory = mkdtempSync(path.join(tmpdir(), 'mf-status-'))
let t: TestApp
let company: TestCompany

const line = async (key: string) =>
  (await company.owner.call(upkeepApi.health)).checks.find((c) => c.key === key)

const addPrinter = (name: string) =>
  company.owner.call(devicesApi.addPeripheral, {
    body: {
      kind: 'printer',
      name,
      connection: 'network',
      address: '192.168.1.50',
      bridgeId: null,
      widthDots: 576,
      cuts: true,
      drawer: false,
      spareId: null,
      tillId: null,
      provider: null,
      routes: [],
    },
  })

beforeAll(async () => {
  t = await createTestApp({ nodeKind: 'venue', statusDir: directory })
  company = await t.company()
})
afterAll(async () => {
  await t.close()
  rmSync(directory, { recursive: true, force: true })
})

describe('the health page', () => {
  it('says that no printer is set up, and nothing about delivery apps or messages there are none of', async () => {
    expect(await line('printers')).toMatchObject({ level: 'off', code: 'none' })
    expect(await line('delivery')).toBeUndefined()
    expect(await line('messages')).toBeUndefined()
  })

  it('misses the computer that prints, and names a printer that is out of paper', async () => {
    const printer = await addPrinter('Kitchen')
    expect(await line('printers')).toMatchObject({ level: 'ok', code: 'ready' })
    expect(await line('bridge')).toMatchObject({ level: 'bad', code: 'missing' })
    await t.as(company, (ctx) =>
      ctx.tx
        .updateTable('devices.peripheral')
        .set({ status: 'no_paper' })
        .where('id', '=', printer.id)
        .execute(),
    )
    expect(await line('printers')).toMatchObject({ level: 'bad', code: 'down', params: { names: 'Kitchen' } })
  })

  it('notices that the computer that prints went quiet', async () => {
    const id = crypto.randomUUID()
    await t.as(company, async (ctx) => {
      await ctx.tx
        .insertInto('identity.device')
        .values({
          id,
          companyId: company.companyId,
          branchId: company.branchId,
          name: 'Office PC',
          kind: 'bridge',
        })
        .execute()
      await ctx.tx
        .insertInto('devices.bridge')
        .values({
          id,
          companyId: company.companyId,
          branchId: company.branchId,
          seenAt: ctx.now.toISOString(),
        })
        .execute()
    })
    expect(await line('bridge')).toMatchObject({ level: 'ok', params: { names: 'Office PC' } })
    t.clock.advance({ minutes: 5 })
    expect(await line('bridge')).toMatchObject({ level: 'bad', code: 'away' })
    expect(await company.owner.call(identityApi.me)).toBeDefined()
  })
})
