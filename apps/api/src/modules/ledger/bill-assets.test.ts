import { identityApi, ledgerApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'

/** Equipment from supplier bills when events come twice, or a credit arrives before its bill. */

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const registered = async () => {
  const company = await t.company()
  await company.owner.call(identityApi.updateCompany, {
    body: { name: 'Palm', legalName: 'Palm LLC', trn: '100000000000003', language: 'en' },
  })
  return company
}
const billOf = (billId: string) => ({
  billId,
  supplierId: newId(),
  supplierName: 'Kitchen House',
  number: 'KH-2',
  date: '2027-01-01',
  dueDate: '2027-01-31',
  lines: [
    { account: 'equipment', description: 'Fryer', netFils: 120_000, vatFils: 6_000, writeOffMonths: 12 },
  ],
  netFils: 120_000,
  vatFils: 6_000,
  totalFils: 126_000,
  recoverableVatFils: 6_000,
})
const creditOf = (billId: string, creditId: string, costFils: number) => ({
  creditId,
  billId,
  supplierId: newId(),
  date: '2027-01-01',
  netFils: costFils,
  vatFils: 0,
  totalFils: costFils,
  lines: [{ account: 'equipment', costFils, billLine: 0 }],
})
const fryer = async (company: TestCompany) => (await company.owner.call(ledgerApi.listAssets))[0]

describe('equipment from a supplier bill', () => {
  it('is one asset with one credit, however often and in whatever order the events come', async () => {
    const company = await registered()
    const [billId, creditId] = [newId(), newId()]
    const send = (name: 'bill' | 'credit') =>
      t.as(company, (ctx) =>
        name === 'bill'
          ? ctx.emit('purchasing.bill_posted', billOf(billId))
          : ctx.emit('purchasing.supplier_credit_posted', creditOf(billId, creditId, 40_000)),
      )
    for (const name of ['credit', 'bill', 'credit', 'bill'] as const) {
      await send(name)
      await t.drainEvents()
    }
    expect(await company.owner.call(ledgerApi.listAssets)).toHaveLength(1)
    expect(await fryer(company)).toMatchObject({ costFils: 80_000, valueFils: 80_000 - 6_667 })
  })

  it('goes back whole when all of it is credited, and takes its wear with it', async () => {
    const company = await registered()
    const billId = newId()
    await t.as(company, (ctx) => ctx.emit('purchasing.bill_posted', billOf(billId)))
    await t.drainEvents()
    await t.as(company, (ctx) =>
      ctx.emit('purchasing.supplier_credit_posted', creditOf(billId, newId(), 120_000)),
    )
    await t.drainEvents()
    expect(await fryer(company)).toMatchObject({ status: 'returned', valueFils: 0 })
    const { trialBalance } = await company.owner.call(ledgerApi.statements, {
      query: { from: '2027-01-01', to: '2027-12-31' },
    })
    const of = (code: string) => {
      const row = trialBalance.find((r) => r.code === code)
      return row ? row.debitFils - row.creditFils : 0
    }
    expect([of('1700'), of('1710'), of('6350')]).toEqual([0, 0, 0])
  })
})
