import { identityApi, taxApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client } from '../../../test/harness.ts'
import { createTwoServers, sell, until } from '../../../test/two-servers.ts'
import { TestEInvoiceProvider, useEInvoiceProvider } from './infrastructure/einvoice-provider.ts'

class Counting extends TestEInvoiceProvider {
  readonly submits: string[] = []
  override submit(...args: Parameters<TestEInvoiceProvider['submit']>) {
    this.submits.push(args[1])
    return super.submit(...args)
  }
}
const provider = new Counting()

let servers: Awaited<ReturnType<typeof createTwoServers>>
let venue: Client
beforeAll(async () => {
  useEInvoiceProvider(provider)
  servers = await createTwoServers()
  const { company } = servers
  await company.owner.call(identityApi.updateCompany, {
    body: { name: 'Palm', legalName: 'Palm LLC', trn: '100000000000003', language: 'en' },
  })
  await company.owner.call(identityApi.updateBranch, {
    params: { id: company.branchId },
    body: {
      name: 'Main',
      emirate: 'DXB',
      venueTypes: ['restaurant'],
      address: 'Marina Walk 1',
      tradeLicenceNo: 'CN-100',
    },
  })
  await company.owner.call(taxApi.saveEInvoiceSettings, {
    body: {
      enabled: true,
      licenceAuthority: 'DED',
      itemType: 'S',
      itemCode: '996331',
      providerAppointedOn: '2027-01-01',
    },
  })
  await servers.connect()
  const login = await servers.venue.anonymous().call(identityApi.login, {
    body: { email: 'owner1@example.com', password: 'correct horse battery' },
  })
  if (login.next !== 'done') throw new Error('Sign-in did not finish')
  venue = new Client(servers.venue.app, { token: login.token, branchId: company.branchId })
}, 30_000)
afterAll(async () => {
  await servers.close()
  useEInvoiceProvider(new TestEInvoiceProvider())
})

const states = (side: 'cloud' | 'venue') =>
  servers[side].as(servers.company, (ctx) =>
    ctx.tx.selectFrom('tax.einvoice').select(['id', 'state', 'attempts']).execute(),
  )
/** Every server looks at its queue, a few minutes in a row. */
async function aFewMinutes() {
  for (let i = 0; i < 3; i++) {
    for (const t of [servers.venue, servers.cloud]) {
      t.clock.advance({ minutes: 1 })
      await t.app.worker.runDueSchedules()
    }
  }
}

describe('e-invoices with a server in the venue', () => {
  it('are queued at the venue while offline and sent by the cloud exactly once', async () => {
    await servers.unplug()
    const sale = await sell(servers.venue, servers.company, 10_500)
    await venue.call(taxApi.reissueInvoice, {
      params: { id: sale.id },
      body: {
        buyer: {
          name: 'Gulf Trading LLC',
          trn: '100000000000003',
          address: 'Office 4, Deira',
          emirate: 'DXB',
        },
      },
    })
    await until('the venue to queue it', async () => (await states('venue')).length === 1)
    await aFewMinutes()
    expect(provider.submits).toEqual([])
    expect(await states('venue')).toMatchObject([{ state: 'waiting', attempts: 0 }])

    servers.cable.plugIn()
    await servers.settled()
    await until('the cloud to have it', async () => (await states('cloud')).length === 1)
    await aFewMinutes()
    const [row] = await states('cloud')
    expect(row).toMatchObject({ state: 'accepted', attempts: 1 })
    expect(provider.submits).toEqual([row?.id])
    await until('the venue to hear of it', async () => (await states('venue'))[0]?.state === 'accepted')
    await aFewMinutes()
    expect(provider.submits).toHaveLength(1)
  }, 60_000)
})
