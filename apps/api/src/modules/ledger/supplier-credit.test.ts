import { identityApi, ledgerApi, purchasingApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'

// A price credit on a bill that was already paid is money the supplier owes back: it comes off the next bill.

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

it('sets a credit on a paid bill against what is still owed to that supplier, and never lets it be paid twice', async () => {
  t.clock.set('2027-01-05T08:00:00Z')
  const company = await t.company()
  const owner = company.owner
  await owner.call(identityApi.updateCompany, {
    body: { name: 'Palm', legalName: 'Palm LLC', trn: '100000000000003', language: 'en' },
  })
  const supplier = async (name: string) => {
    const id = crypto.randomUUID()
    await owner.call(purchasingApi.saveSupplier, { params: { id }, body: { name } })
    return id
  }
  const gulf = await supplier('Gulf Foods')
  const other = await supplier('Other')
  const bill = (supplierId: string, number: string, netFils: number) =>
    owner.call(purchasingApi.postBill, {
      body: {
        supplierId,
        number,
        date: '2027-01-05',
        lines: [{ account: 'maintenance', description: number, netFils, vatFils: 0 }],
      },
    })
  const open = async () => {
    await t.drainEvents()
    return Object.fromEntries((await owner.call(ledgerApi.openBills)).map((b) => [b.number, b.openFils]))
  }
  const pay = (billId: string, amountFils: number) =>
    owner.call(ledgerApi.pay, {
      body: { date: '2027-01-05', method: 'bank', reference: 'T', bills: [{ billId, amountFils }] },
    })

  const first = await bill(gulf, 'A', 10_000)
  await open()
  await pay(first.id, 10_000)
  const line = (await owner.call(purchasingApi.bill, { params: { id: first.id } })).lines[0]
  await owner.call(purchasingApi.creditBill, {
    params: { id: first.id },
    body: {
      number: 'CN-1',
      date: '2027-01-05',
      reason: 'Wrong price',
      lines: [{ billLineId: line?.id ?? '', netFils: 3_000, vatFils: 0 }],
    },
  })
  const second = await bill(gulf, 'B', 5_000)
  await bill(other, 'C', 4_000)
  // The credit is Gulf Foods' own: another supplier's bill is not touched.
  expect(await open()).toEqual({ B: 2_000, C: 4_000 })
  await expect(pay(second.id, 2_001)).rejects.toMatchObject({ code: 'more_than_open' })
  await pay(second.id, 2_000)
  expect(await open()).toEqual({ C: 4_000 })
  const { trialBalance } = await owner.call(ledgerApi.statements, {
    query: { from: '2027-01-01', to: '2027-01-31' },
  })
  const owed = trialBalance.find((a) => a.name === 'Owed to suppliers')
  expect((owed?.creditFils ?? 0) - (owed?.debitFils ?? 0)).toBe(4_000)
})
