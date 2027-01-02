import {
  identityApi,
  orderingApi,
  paymentsApi,
  purchasingApi,
  setupApi,
  stockApi,
  taxApi,
} from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client } from '../../../test/harness.ts'
import { createTwoServers, until } from '../../../test/two-servers.ts'

let servers: Awaited<ReturnType<typeof createTwoServers>>
/** The owner at a screen that talks to the server in the venue. */
let venue: Client

beforeAll(async () => {
  servers = await createTwoServers()
  await servers.connect()
  const login = await servers.venue.anonymous().call(identityApi.login, {
    body: { email: 'owner1@example.com', password: 'correct horse battery' },
  })
  if (login.next !== 'done') throw new Error('Sign-in did not finish')
  venue = new Client(servers.venue.app, { token: login.token, branchId: servers.company.branchId })
}, 30_000)
afterAll(() => servers.close())

describe('setting up and practising at a venue without internet', () => {
  it('imports, undoes, practises and types in the old till, and the cloud gets it all', async () => {
    const { company, menu } = servers
    await servers.settled()
    await servers.unplug()

    const bring = (kind: 'suppliers' | 'ingredients', rows: Record<string, string>[]) =>
      venue.call(setupApi.runImport, { body: { kind, apply: true, fileName: `${kind}.csv`, rows } })
    const suppliers = await bring('suppliers', [{ name: 'Gulf Foods' }])
    await bring('ingredients', [{ name: 'Flour', unit: 'kg', openingQty: '10', openingPrice: '4' }])
    await venue.call(setupApi.undoImport, { params: { id: suppliers.runId as string } })
    await venue.call(setupApi.saveOldTill, {
      params: { day: '2027-01-01' },
      body: { amountFils: 9_900 },
    })
    await venue.call(setupApi.markStep, { params: { key: 'charges' }, body: { mark: 'done' } })
    await venue.call(orderingApi.startPractice, { body: {} })
    const order = await venue.call(orderingApi.openOrder, { body: { channel: 'counter' } })
    const full = await venue.call(orderingApi.addLines, {
      params: { id: order.id },
      body: { lines: [{ menuItemId: menu.items.latte, qty: 1_000 }], send: true },
    })
    const checkId = full.checks[0]?.id ?? ''
    const due = (await venue.call(paymentsApi.check, { params: { id: checkId } })).cashDueFils
    await venue.call(paymentsApi.pay, {
      params: { id: checkId },
      body: { paymentId: crypto.randomUUID(), method: 'cash', amountFils: due },
    })
    await venue.call(orderingApi.stopPractice, { body: {} })

    servers.cable.plugIn()
    await servers.settled()
    await until('the cloud to have the undone import', async () =>
      (await company.owner.call(setupApi.listImports)).some(
        (r) => r.kind === 'suppliers' && r.undoneAt !== null,
      ),
    )
    await servers.cloud.drainEvents()

    const cloud = company.owner
    expect((await cloud.call(setupApi.listImports)).map((r) => r.kind).sort()).toEqual([
      'ingredients',
      'suppliers',
    ])
    expect((await cloud.call(purchasingApi.suppliers)).map((s) => s.status)).toEqual(['archived'])
    expect((await cloud.call(stockApi.list)).find((i) => i.name === 'Flour')?.onHandQty).toBe(10_000_000)
    expect((await cloud.call(setupApi.oldTill))[0]).toMatchObject({ oldFils: 9_900, newFils: 0 })
    const status = await cloud.call(setupApi.status)
    expect(status.steps.find((s) => s.key === 'charges')?.state).toBe('done')
    expect(status.steps.find((s) => s.key === 'practice')?.state).toBe('done')
    // The practice order came up marked, and nothing of it was ever sold.
    expect((await cloud.call(orderingApi.history, { query: {} })).items).toEqual([])
    expect((await cloud.call(taxApi.listInvoices, { query: {} })).items).toEqual([])
    const sold = await cloud.call(stockApi.list)
    expect(sold.every((i) => i.onHandQty >= 0)).toBe(true)
  }, 60_000)
})
