import { purchasingApi as api, identityApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { books } from '../../../test/payments-fixture.ts'
import { remindReturnables } from './application/returnables.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

let company: TestCompany
let supplier: string
let keg: string

beforeEach(async () => {
  t.clock.set('2027-01-01T08:00:00Z')
  company = await t.company()
  await company.owner.call(identityApi.updateCompany, {
    body: { name: 'Palm Kitchen', legalName: 'Palm Kitchen LLC', trn: '100123456700003', language: 'en' },
  })
  supplier = crypto.randomUUID()
  await company.owner.call(api.saveSupplier, {
    params: { id: supplier },
    body: { name: 'Gulf Brewers', trn: '100000000000003', termsDays: 30 },
  })
  keg = crypto.randomUUID()
  await company.owner.call(api.saveReturnable, {
    params: { id: keg },
    body: { supplierId: supplier, name: 'Keg 30 l', kind: 'keg', depositFils: 15_000, returnDays: 14 },
  })
})

/** A bill for beer with the deposit of four kegs on it. */
const bill = async (number = 'B-1') =>
  (
    await company.owner.call(api.postBill, {
      body: {
        supplierId: supplier,
        number,
        date: '2027-01-01',
        lines: [
          { account: 'other', description: 'Beer', netFils: 100_000, vatFils: 5_000 },
          { account: 'returnables', description: 'Keg deposit', netFils: 60_000, vatFils: 0 },
        ],
      },
    })
  ).id

const board = () => company.owner.call(api.returnables)
const held = async () => (await board()).kinds.find((k) => k.id === keg)
const move = (body: object) => ({ moveId: crypto.randomUUID(), returnableId: keg, ...body }) as never
const balances = async () => {
  await t.drainEvents()
  const all = await books(company, '2027-01-31')
  return {
    deposits: all['Deposits on returnable containers'] ?? 0,
    claims: all['Owed back by suppliers for containers'] ?? 0,
    lost: all['Containers not returned'] ?? 0,
    payables: all['Owed to suppliers'] ?? 0,
  }
}

describe('containers that go back to the supplier', () => {
  it('books the deposit as money held by the supplier, not as a cost', async () => {
    const id = await bill()
    expect((await board()).billsToRecord).toMatchObject([{ billId: id, depositFils: 60_000 }])
    const body = move({ qty: 4, billId: id })
    await company.owner.call(api.receiveReturnables, { body })
    // A second tap records nothing more.
    await company.owner.call(api.receiveReturnables, { body })
    expect(await held()).toMatchObject({ heldQty: 4, heldFils: 60_000, overdue: false })
    expect((await board()).billsToRecord).toEqual([])
    expect(await balances()).toEqual({ deposits: 60_000, claims: 0, lost: 0, payables: -165_000 })
    // No more containers than the bill has deposit for.
    await expect(
      company.owner.call(api.receiveReturnables, { body: move({ qty: 1, billId: id }) }),
    ).rejects.toMatchObject({ code: 'more_than_billed' })
  })

  it('takes a supplier credit against the deposit only for containers that never came', async () => {
    const id = await bill()
    await company.owner.call(api.receiveReturnables, { body: move({ qty: 2, billId: id }) })
    const line = (await company.owner.call(api.bill, { params: { id } })).lines.find(
      (l) => l.account === 'returnables',
    )
    const credit = (number: string, netFils: number) =>
      company.owner.call(api.creditBill, {
        params: { id },
        body: {
          number,
          date: '2027-01-01',
          reason: 'Deposit taken back',
          lines: [{ billLineId: line?.id as string, netFils, vatFils: 0, returnedQty: 0 }],
        },
      })
    // Two kegs are here: their deposit comes back when they go back, not by a credit note as well.
    await expect(credit('CN-1', 30_001)).rejects.toMatchObject({ code: 'deposit_recorded' })
    // Two were billed and never came.
    await credit('CN-2', 30_000)
    expect((await board()).billsToRecord).toEqual([])
    await expect(
      company.owner.call(api.receiveReturnables, { body: move({ qty: 1, billId: id }) }),
    ).rejects.toMatchObject({ code: 'more_than_billed' })
    expect(await balances()).toMatchObject({ deposits: 30_000, payables: -135_000 })
  })

  it('turns what goes back into a claim, and takes it off a bill', async () => {
    const id = await bill()
    await company.owner.call(api.receiveReturnables, { body: move({ qty: 4, billId: id }) })
    const keeper = await t.person(company, 'store_keeper')
    await keeper.call(api.returnReturnables, { body: move({ qty: 3 }) })
    expect(await held()).toMatchObject({ heldQty: 1, heldFils: 15_000 })
    expect((await board()).claims).toMatchObject([{ supplierId: supplier, fils: 45_000 }])
    expect(await balances()).toMatchObject({ deposits: 15_000, claims: 45_000, lost: 0 })
    await expect(keeper.call(api.returnReturnables, { body: move({ qty: 2 }) })).rejects.toMatchObject({
      code: 'more_than_held',
    })

    // Money is the bookkeeper's.
    const settle = (fils: number) => ({
      moveId: crypto.randomUUID(),
      supplierId: supplier,
      fils,
      how: 'bill' as const,
      billId: id,
    })
    await expect(keeper.call(api.settleReturnables, { body: settle(45_000) })).rejects.toMatchObject({
      status: 403,
    })
    await expect(company.owner.call(api.settleReturnables, { body: settle(45_001) })).rejects.toMatchObject({
      code: 'more_than_claimed',
    })
    await company.owner.call(api.settleReturnables, { body: settle(45_000) })
    expect((await board()).claims).toEqual([])
    expect(await balances()).toEqual({ deposits: 15_000, claims: 0, lost: 0, payables: -120_000 })
    const [row] = await company.owner.call(api.bills)
    expect(row).toMatchObject({ status: 'part_paid', paidFils: 45_000 })
  })

  it('writes off what a count does not find', async () => {
    const id = await bill()
    await company.owner.call(api.receiveReturnables, { body: move({ qty: 4, billId: id }) })
    await expect(
      company.owner.call(api.countReturnables, { body: move({ counted: 5 }) }),
    ).rejects.toMatchObject({ code: 'count_more_than_held' })
    await company.owner.call(api.countReturnables, { body: move({ counted: 3 }) })
    expect(await held()).toMatchObject({ heldQty: 3, heldFils: 45_000 })
    expect(await balances()).toMatchObject({ deposits: 45_000, lost: 15_000 })
  })

  it('reminds once about containers held longer than they should be', async () => {
    const id = await bill()
    await company.owner.call(api.receiveReturnables, { body: move({ qty: 4, billId: id }) })
    const notices = () =>
      t.as(company, (ctx) =>
        ctx.tx
          .selectFrom('platform.notification')
          .select('kind')
          .where('kind', '=', 'purchasing.returnables_due')
          .execute(),
      )
    const remind = () => t.as(company, (ctx) => remindReturnables(ctx))
    await remind()
    expect(await notices()).toHaveLength(0)
    t.clock.set('2027-01-20T08:00:00Z')
    await remind()
    await remind()
    expect(await notices()).toHaveLength(1)
    expect(await held()).toMatchObject({ overdue: true, oldestOn: '2027-01-01' })
  })
})
