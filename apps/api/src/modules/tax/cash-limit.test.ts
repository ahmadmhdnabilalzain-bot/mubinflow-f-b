import { identityApi, ledgerApi, purchasingApi, taxApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { blockedCashPurchases, type CashPaid } from './domain/vat-return.ts'

/** Ministerial Decision 256 of 2026: no input VAT on large cash purchases. */

const AED = 100
const paid = (sourceId: string, amountFils: number, entityId = 'a', date = '2027-02-01'): CashPaid => ({
  sourceId,
  paymentId: `${sourceId}:${date}:${amountFils}`,
  date,
  amountFils,
  entityId,
})

describe('the limits', () => {
  it('blocks one purchase above AED 100,000 in cash, over all its payments', () => {
    expect(blockedCashPurchases([paid('one', 100_000 * AED)]).size).toBe(0)
    expect([...blockedCashPurchases([paid('one', 60_000 * AED), paid('one', 40_001 * AED)])]).toEqual(['one'])
  })

  it('adds up 12 months of cash for each legal entity on its own', () => {
    const ten = Array.from({ length: 10 }, (_, i) => paid(`p${i}`, 100_000 * AED))
    expect(blockedCashPurchases([...ten, paid('b', 50_000 * AED, 'b')]).size).toBe(0)
    expect([...blockedCashPurchases([...ten, paid('more', 1 * AED, 'a', '2027-02-02')])]).toEqual(['more'])
    // More than a year later the old payments no longer count.
    expect(blockedCashPurchases([...ten, paid('later', 1 * AED, 'a', '2028-02-02')]).size).toBe(0)
  })

  it('counts nothing paid before the rule started', () => {
    expect(blockedCashPurchases([paid('old', 500_000 * AED, 'a', '2026-12-31')]).size).toBe(0)
  })
})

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

async function expense(company: TestCompany, grossFils: number) {
  const accounts = await company.owner.call(ledgerApi.accounts)
  const added = await company.owner.call(ledgerApi.addExpense, {
    body: {
      date: '2027-01-01',
      accountId: accounts.find((a) => a.type === 'expense' && a.key)?.id as string,
      grossFils,
      vatFils: Math.round(grossFils / 21),
      paidFrom: 'cash_safe',
      branchId: company.branchId,
    },
  })
  await t.drainEvents()
  return added.id
}

const claimed = async (company: TestCompany) => {
  const { boxes, documents } = await company.owner.call(taxApi.vatReturn, {
    query: { from: '2027-01-01', to: '2027-03-31' },
  })
  return { vat: boxes.find((b) => b.box === '9')?.vatFils, blocked: documents.filter((d) => d.blockedCash) }
}

const check = (company: TestCompany, amountFils: number, billId?: string) =>
  company.owner.call(taxApi.checkCashLimit, {
    body: { date: '2027-01-01', branchId: company.branchId, supplies: [{ billId, amountFils }] },
  })

describe('before a cash payment', () => {
  it('warns when one purchase or the 12-month total would pass a limit', async () => {
    const company = await registered()
    expect(await check(company, 100_000 * AED)).toMatchObject({ overSupply: false, overYear: false })
    expect(await check(company, 100_001 * AED)).toMatchObject({ overSupply: true, overYear: false })
    for (let i = 0; i < 10; i += 1) await expense(company, 99_000 * AED)
    expect(await check(company, 10_000 * AED)).toMatchObject({
      overSupply: false,
      overYear: false,
      yearFils: 1_000_000 * AED,
    })
    expect(await check(company, 10_001 * AED)).toMatchObject({ overSupply: false, overYear: true })
  })

  it('counts what was already paid in cash on a supplier bill', async () => {
    const company = await registered()
    const supplierId = newId()
    await company.owner.call(purchasingApi.saveSupplier, {
      params: { id: supplierId },
      body: { name: 'Roma', trn: '100000000000003' },
    })
    const { id } = await company.owner.call(purchasingApi.postBill, {
      body: {
        supplierId,
        number: 'B-1',
        date: '2027-01-01',
        lines: [
          {
            account: 'other',
            description: 'Oven',
            netFils: 200_000 * AED,
            vatFils: 10_000 * AED,
            claimVat: true,
          },
        ],
      },
    })
    await t.drainEvents()
    await company.owner.call(ledgerApi.pay, {
      body: { date: '2027-01-01', method: 'cash', bills: [{ billId: id, amountFils: 90_000 * AED }] },
    })
    await t.drainEvents()
    expect(await check(company, 10_000 * AED, id)).toMatchObject({ overSupply: false })
    expect(await check(company, 10_001 * AED, id)).toMatchObject({ overSupply: true })
  })

  it('gives nothing back for a cancelled expense whose VAT was never claimed, and forgets its cash', async () => {
    const company = await registered()
    const id = await expense(company, 105_000 * AED)
    expect(await claimed(company)).toMatchObject({ vat: 0 })
    await company.owner.call(ledgerApi.cancelExpense, { params: { id } })
    await t.drainEvents()
    expect(await claimed(company)).toMatchObject({ vat: 0 })
    expect(await check(company, 1)).toMatchObject({ yearFils: 1 })
  })
})
