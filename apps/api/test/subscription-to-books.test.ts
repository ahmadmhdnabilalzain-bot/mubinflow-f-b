import { customersApi, subscriptionApi } from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { withSystem } from '../src/platform/db.ts'
import { Client, createTestApp, type TestApp, type TestCompany } from './harness.ts'
import { operatorOwner, type StaffClient } from './operator-fixture.ts'
import { books, giveTrn } from './payments-fixture.ts'

// A subscription followed from the plan a customer chooses to the seller's own books: invoice, VAT, payment, credit note.

let t: TestApp
let seller: StaffClient
let sellerBooks: TestCompany
let customer: TestCompany

const business = {
  companyName: 'MubinFlow',
  legalName: 'MubinFlow Systems LLC',
  trn: '100123456700003',
  address: 'Office 12, Business Bay',
  emirate: 'DXB' as const,
  trialDays: 30,
  pausePercent: 25,
  supportPhone: '+971 4 000 0000',
  supportEmail: 'help@seller.example.com',
  supportHours: '8:00 to 02:00, every day',
}

const today = () => t.clock.now().toISOString().slice(0, 10)

beforeAll(async () => {
  t = await createTestApp()
  seller = await operatorOwner(t)
  await seller.call(customersApi.saveSellerBusiness, { body: business })
  customer = await t.company()
  await giveTrn(customer)
  await t.drainEvents()
  const { sellerCompanyId, sellerBranchId } = await withSystem(t.app.services.db, (tx) =>
    tx.selectFrom('operator.business').selectAll().executeTakeFirstOrThrow(),
  )
  // Somebody who may read the seller's books, as the seller's accountant would.
  const owner = new Client(t.app, { companyId: sellerCompanyId ?? '', branchId: sellerBranchId ?? '' })
  sellerBooks = { companyId: sellerCompanyId ?? '', branchId: sellerBranchId ?? '', owner }
})
afterAll(() => t.close())

/** A session of an accountant of the seller, made directly: the books are read through the ledger's own screens. */
async function readBooks(): Promise<Record<string, number>> {
  const { createSession } = await import('../src/platform/session.ts')
  const token = await t.as(sellerBooks, async (ctx) => {
    const user = await ctx.tx.selectFrom('identity.appUser').select('id').executeTakeFirstOrThrow()
    return createSession(ctx.tx, {
      id: ctx.newId(),
      companyId: ctx.companyId,
      kind: 'user',
      subjectId: user.id,
      expiresAt: new Date(ctx.now.getTime() + 3_600_000),
    })
  })
  sellerBooks.owner.token = token
  return books(sellerBooks, today())
}

const bill = () => seller.call(customersApi.billCustomer, { params: { id: customer.companyId } })
const mine = () => customer.owner.call(subscriptionApi.subscription)

describe('from a subscription to the books of the seller', () => {
  it('lets whoever the seller chooses sign in to its books', async () => {
    const { identityApi } = await import('@mubinflow/contracts')
    expect((await seller.call(customersApi.sellerBusiness)).booksEmail).toBeNull()
    const login = { email: 'books@seller.example.com', password: 'accountant password' }
    await seller.call(customersApi.saveBooksLogin, { body: login })
    const answer = await t.anonymous().call(identityApi.login, { body: login })
    expect(answer.next).toBe('done')
    expect((await seller.call(customersApi.sellerBusiness)).booksEmail).toBe(login.email)
  })

  it('invoices each period once, with VAT, and books payment and credit note to the fil', async () => {
    // Nothing is due during the trial, also not after choosing a plan early.
    await customer.owner.call(subscriptionApi.choosePlan, { body: { plan: 'restaurant' } })
    await expect(bill()).resolves.toEqual({ invoiceNumber: null })
    const freeUntil = addDays(today(), 29)

    t.clock.set(`${addDays(freeUntil, 1)}T08:00:00Z`)
    const { operatorAuthApi } = await import('@mubinflow/contracts')
    const { totpCode } = await import('../src/platform/crypto.ts')
    const session = await t.anonymous().call(operatorAuthApi.operatorLogin, {
      body: {
        email: seller.email,
        password: 'seller staff password',
        code: totpCode(seller.secret, t.clock.now()),
      },
    })
    if (session.next === 'done') seller.token = session.token
    const { identityApi } = await import('@mubinflow/contracts')
    const me = await t.anonymous().call(identityApi.login, {
      body: { email: 'owner1@example.com', password: 'correct horse battery' },
    })
    if (me.next === 'done') customer.owner.token = me.token

    // Asked twice at the same moment, one invoice.
    const results = await Promise.all([bill(), bill()])
    const numbers = results.map((r) => r.invoiceNumber).filter(Boolean)
    expect(numbers).toHaveLength(1)
    await t.drainEvents()

    const charge = (await mine()).charges[0]
    // AED 449 before VAT, 5% on top.
    expect(charge).toMatchObject({
      netFils: 44_900,
      vatFils: 2_245,
      totalFils: 47_145,
      periodStart: addDays(freeUntil, 1),
      dueOn: addDays(today(), 14),
      paidOn: null,
    })
    const document = await customer.owner.call(subscriptionApi.chargeInvoice, {
      params: { id: charge?.id ?? '' },
    })
    expect(document).toMatchObject({
      number: numbers[0],
      kind: 'full',
      seller: { legalName: 'MubinFlow Systems LLC', trn: '100123456700003' },
      buyer: { name: 'Palm Kitchen LLC', trn: '100000000000003' },
    })
    expect(Object.values(await readBooks()).reduce((a, b) => a + b, 0)).toBe(0)
    expect(await readBooks()).toEqual({
      'Owed by account customers': 47_145,
      'VAT collected on sales': -2_245,
      'Other sales': -44_900,
    })

    const pay = () =>
      seller.call(customersApi.recordPayment, {
        params: { id: charge?.id ?? '' },
        body: {
          customerId: customer.companyId,
          paidOn: today(),
          method: 'bank_transfer',
          reference: 'TT-881',
        },
      })
    const paid = await Promise.allSettled([pay(), pay()])
    expect(paid.map((p) => p.status).sort()).toEqual(['fulfilled', 'rejected'])
    await t.drainEvents()
    expect(await readBooks()).toEqual({
      Bank: 47_145,
      'VAT collected on sales': -2_245,
      'Other sales': -44_900,
    })
    expect((await mine()).charges[0]?.paidOn).toBe(today())

    // The next month, then taken back: the credit note reverses it.
    const end = (await mine()).charges[0]?.periodEnd ?? ''
    t.clock.set(`${addDays(end, 1)}T08:00:00Z`)
    const again = await t.anonymous().call(operatorAuthApi.operatorLogin, {
      body: {
        email: seller.email,
        password: 'seller staff password',
        code: totpCode(seller.secret, t.clock.now()),
      },
    })
    if (again.next === 'done') seller.token = again.token
    expect((await bill()).invoiceNumber).not.toBeNull()
    await t.drainEvents()
    const open = await seller.call(customersApi.openCharges)
    expect(open).toMatchObject([{ customerName: 'Palm Kitchen', totalFils: 47_145 }])
    await seller.call(customersApi.cancelCharge, {
      params: { id: open[0]?.id ?? '' },
      body: { customerId: customer.companyId, reason: 'Billed the wrong plan' },
    })
    await t.drainEvents()
    expect(await seller.call(customersApi.openCharges)).toEqual([])
    expect(await readBooks()).toMatchObject({
      Bank: 47_145,
      'Other sales': -44_900,
      'VAT collected on sales': -2_245,
    })
    expect((await readBooks())['Owed by account customers']).toBeUndefined()
  })
})
