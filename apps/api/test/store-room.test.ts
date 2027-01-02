import { identityApi, stockApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from './harness.ts'

let t: TestApp
let co: TestCompany
let store: string
let other: string
beforeAll(async () => {
  t = await createTestApp()
  co = await t.company()
  const add = async (name: string, venueTypes: ('store' | 'restaurant')[]) =>
    (await co.owner.call(identityApi.createBranch, { body: { name, emirate: 'DXB', venueTypes } })).id
  store = await add('Central store', ['store'])
  other = await add('Mall', ['restaurant'])
  await co.owner.call(stockApi.importRows, {
    body: { rows: [{ name: 'Flour', unit: 'kg', openingQty: 100, openingPrice: 3 }] },
    branchId: store,
  })
})
afterAll(() => t.close())

const onHand = async (branchId: string) =>
  (await co.owner.call(stockApi.list, { branchId })).find((r) => r.name === 'Flour')?.onHandQty ?? 0

it('is drawn from by a transfer that nobody has to confirm', async () => {
  const flour = (await co.owner.call(stockApi.list, { branchId: store })).find((r) => r.name === 'Flour')
  const send = (from: string, otherBranchId: string, direction: 'send' | 'request' = 'send') =>
    co.owner.call(stockApi.createTransfer, {
      body: { direction, otherBranchId, lines: [{ ingredientId: flour?.id as string, qty: 10_000_000 }] },
      branchId: from,
    })
  await send(store, co.branchId)
  expect([await onHand(store), await onHand(co.branchId)]).toEqual([90_000_000, 10_000_000])

  // The outlet asks, the store sends, and it is there.
  const asked = await send(other, store, 'request')
  await co.owner.call(stockApi.moveTransfer, {
    params: { id: asked.id },
    body: { action: 'send', lines: [{ ingredientId: flour?.id as string, qty: 5_000_000 }] },
    branchId: store,
  })
  expect(await onHand(other)).toBe(5_000_000)
  const list = await co.owner.call(stockApi.transfers, { branchId: store })
  expect(list.map((x) => x.status)).toEqual(['received', 'received'])

  // Between two outlets the receiver still confirms.
  await send(co.branchId, other)
  expect(await onHand(other)).toBe(5_000_000)
})
