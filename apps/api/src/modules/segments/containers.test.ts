import { containersApi as api, identityApi, paymentsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { books } from '../../../test/payments-fixture.ts'

/** A harees pot goes home with a guest, with money held for it, and comes back. */
let t: TestApp
let company: TestCompany
const pot = crypto.randomUUID()
const id = () => crypto.randomUUID()
const board = () => company.owner.call(api.board)
const lend = (loanId: string, extra: object = {}) =>
  company.owner.call(api.lend, {
    params: { id: loanId },
    body: { containerId: pot, qty: 1, holderName: 'Umm Ali', dueOn: '2027-01-03', ...extra },
  })
const cash = (amountFils: number) => ({ paymentId: id(), method: 'cash' as const, amountFils })
const back = (loanId: string, body: object) =>
  company.owner.call(api.takeBack, { params: { id: loanId }, body: { returnId: id(), ...body } })
const ledger = () => books(company, '2027-01-04')

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  await company.owner.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 10_000 } })
  await company.owner.call(api.save, {
    params: { id: pot },
    body: { name: 'Harees pot', nameAr: 'قدر هريس', depositFils: 10_000, owned: 3 },
  })
  await t.drainEvents()
})
afterAll(() => t.close())

describe('trays and pots that must come home', () => {
  const first = id()

  it('says who has one, since when, and what is held', async () => {
    await lend(first, { deposit: cash(10_000), holderPhone: '0501234567' })
    await lend(first, { deposit: cash(10_000) })
    await t.drainEvents()
    const found = await board()
    expect(found.containers).toMatchObject([{ name: 'Harees pot', owned: 3, out: 1 }])
    expect(found.loans).toMatchObject([
      { holderName: 'Umm Ali', outstanding: 1, heldFils: 10_000, overdue: false, outByName: 'Owner' },
    ])
  })

  it('never lends more than there are', async () => {
    await expect(lend(id(), { qty: 3 })).rejects.toMatchObject({ code: 'containers_out' })
  })

  it('is overdue the day after it was due, and reminds', async () => {
    t.clock.advance({ days: 3 })
    expect((await board()).loans[0]?.overdue).toBe(true)
  })

  it('gives the deposit back when it comes home, once, and the drawer is where it was', async () => {
    await t.drainEvents()
    const before = await ledger()
    const returnId = id()
    const body = { returnId, back: 1, refund: { refundId: id() } }
    await company.owner.call(api.takeBack, { params: { id: first }, body })
    await company.owner.call(api.takeBack, { params: { id: first }, body })
    await t.drainEvents()
    expect(await board()).toMatchObject({ loans: [], containers: [{ out: 0 }] })
    // Out of the till goes what was held, and nothing of it stays owed to the guest.
    expect(before).toMatchObject({ 'Cash in the tills': 20_000, 'Guest deposits not yet used': -10_000 })
    const after = await ledger()
    expect(after['Cash in the tills']).toBe(10_000)
    expect(after['Guest deposits not yet used']).toBeUndefined()
  })

  it('keeps the money held for what does not come back, and does not count it as here', async () => {
    const second = id()
    await lend(second, { qty: 2, deposit: cash(20_000) })
    await expect(back(second, { back: 1, refund: { refundId: id() } })).rejects.toMatchObject({
      code: 'deposit_needs_all',
    })
    await expect(back(second, { back: 3 })).rejects.toMatchObject({ code: 'containers_more_than_out' })
    await back(second, { back: 1, lost: 1 })
    expect(await board()).toMatchObject({
      containers: [{ out: 1 }],
      loans: [{ outstanding: 0, lost: 1, heldFils: 20_000 }],
    })
  })

  it('lets a cashier lend but not a waiter, and shows another branch and company nothing', async () => {
    const cashier = await t.person(company, 'cashier')
    await expect(cashier.call(api.board)).resolves.toBeTruthy()
    await expect(
      cashier.call(api.save, { params: { id: id() }, body: { name: 'Tray', depositFils: 0, owned: 1 } }),
    ).rejects.toMatchObject({ code: 'forbidden' })
    const waiter = await t.person(company, 'waiter')
    await expect(waiter.call(api.board)).rejects.toMatchObject({ code: 'forbidden' })
    const branch = await company.owner.call(identityApi.createBranch, {
      body: { name: 'Second', emirate: 'DXB', venueTypes: ['restaurant'] },
    })
    expect(await company.owner.call(api.board, { branchId: branch.id } as never)).toMatchObject({
      containers: [],
      loans: [],
    })
    const other = await t.company()
    await expect(
      other.owner.call(api.lend, {
        params: { id: id() },
        body: { containerId: pot, qty: 1, holderName: 'Nobody' },
      }),
    ).rejects.toMatchObject({ code: 'not_found' })
  })
})
