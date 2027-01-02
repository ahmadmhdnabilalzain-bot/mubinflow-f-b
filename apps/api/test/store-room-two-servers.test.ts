import { identityApi, stockApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createTwoServers, until } from './two-servers.ts'

/** The outlet runs its own server; the store room is in the cloud. Each writes only its own side. */
let servers: Awaited<ReturnType<typeof createTwoServers>>
let store: string
beforeAll(async () => {
  servers = await createTwoServers({ venueTypes: ['restaurant'] })
  const { company } = servers
  store = (
    await company.owner.call(identityApi.createBranch, {
      body: { name: 'Central store', emirate: 'DXB', venueTypes: ['store'] },
    })
  ).id
  await company.owner.call(stockApi.importRows, {
    body: { rows: [{ name: 'Flour', unit: 'kg', openingQty: 100, openingPrice: 3 }] },
    branchId: store,
  })
  await servers.connect()
}, 40_000)
afterAll(() => servers.close())

it('is received by the outlet’s own server, and the cloud hears of it', async () => {
  const { company, venue } = servers
  const flour = (await company.owner.call(stockApi.list, { branchId: store })).find((r) => r.name === 'Flour')
  await company.owner.call(stockApi.createTransfer, {
    body: {
      direction: 'send',
      otherBranchId: company.branchId,
      lines: [{ ingredientId: flour?.id as string, qty: 10_000_000 }],
    },
    branchId: store,
  })
  const status = async () => (await company.owner.call(stockApi.transfers, { branchId: store }))[0]?.status
  await until('the outlet’s receipt to reach the cloud', async () => (await status()) === 'received')
  const there = await venue.as(company, (ctx) =>
    ctx.tx.selectFrom('stock.level').select('qty').where('branchId', '=', company.branchId).execute(),
  )
  expect(there.reduce((sum, row) => sum + Number(row.qty), 0)).toBe(10_000_000)
})
