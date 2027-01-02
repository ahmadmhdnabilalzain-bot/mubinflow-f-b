import { identityApi, taxApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client } from '../../../test/harness.ts'
import { createTwoServers, sell, until } from '../../../test/two-servers.ts'

const TRN_B = '100000000000013'

let servers: Awaited<ReturnType<typeof createTwoServers>>
beforeAll(async () => {
  servers = await createTwoServers()
  await servers.company.owner.call(identityApi.updateCompany, {
    body: { name: 'Palm', legalName: 'Palm LLC', trn: '100000000000003', language: 'en' },
  })
  await servers.connect()
}, 30_000)
afterAll(() => servers.close())

describe('a venue server of a branch that moves to another company', () => {
  it('hears of it, writes under the new number in a series the cloud gave, and sends it up', async () => {
    const { cloud, venue, company } = servers
    const second = crypto.randomUUID()
    await company.owner.call(identityApi.saveLegalEntity, {
      params: { id: second },
      body: { name: 'Palm Marina LLC', trn: TRN_B, emirate: 'DXB' },
    })
    await company.owner.call(identityApi.moveBranch, {
      params: { id: company.branchId },
      body: { entityId: second, from: cloud.clock.now().toISOString().slice(0, 10) },
    })
    await cloud.drainEvents()
    const series = () =>
      cloud.as(company, (ctx) =>
        ctx.tx
          .selectFrom('tax.numberSeries')
          .select('prefix')
          .where('legalEntityId', 'is not', null)
          .executeTakeFirst(),
      )
    const given = (await series())?.prefix
    expect(given).toBeDefined()
    await until('the move and its series to arrive', async () => {
      const [move, own] = await venue.as(company, async (ctx) => [
        await ctx.tx.selectFrom('identity.branchEntity').select('id').executeTakeFirst(),
        await ctx.tx
          .selectFrom('tax.numberSeries')
          .select('id')
          .where('prefix', '=', given ?? '')
          .execute(),
      ])
      return move !== undefined && (own as unknown[]).length === 1
    })

    const invoice = await sell(venue, company, 10_500)
    expect(invoice.number).toBe(`${given}-000001`)
    await until('the invoice to reach the cloud', async () => {
      await venue.drainEvents()
      const row = await cloud.as(company, (ctx) =>
        ctx.tx.selectFrom('tax.invoice').select('number').where('id', '=', invoice.id).executeTakeFirst(),
      )
      return row !== undefined
    })
    const login = await cloud.anonymous().call(identityApi.login, {
      body: { email: 'owner1@example.com', password: 'correct horse battery' },
    })
    if (login.next !== 'done') throw new Error('Sign-in did not finish')
    const owner = new Client(cloud.app, { token: login.token, branchId: company.branchId })
    const day = cloud.clock.now().toISOString().slice(0, 8)
    const declared = await owner.call(taxApi.vatReturn, {
      query: { from: `${day}01`, to: `${day}28`, entityId: second },
    })
    expect(declared.documents.map((d) => d.number)).toEqual([invoice.number])
  })
})
