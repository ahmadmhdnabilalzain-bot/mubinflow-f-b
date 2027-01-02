import { identityApi, ledgerApi, purchasingApi, taxApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'

/** VAT a business declares on itself, and VAT inside the fees taken out of payouts: return and books. */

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
  const supplierId = newId()
  await company.owner.call(purchasingApi.saveSupplier, {
    params: { id: supplierId },
    body: { name: 'Roma Imports' },
  })
  return { company, supplierId }
}
const bill = async (
  company: TestCompany,
  supplierId: string,
  number: string,
  reverseCharge: 'goods_import' | 'services',
  netFils: number,
  claimVat = true,
) => {
  const { id } = await company.owner.call(purchasingApi.postBill, {
    body: {
      supplierId,
      number,
      date: '2027-01-01',
      reverseCharge,
      lines: [{ account: 'other', description: number, netFils, vatFils: 0, claimVat }],
    },
  })
  await t.drainEvents()
  return id
}
const boxes = async (company: TestCompany) => {
  const found = await company.owner.call(taxApi.vatReturn, {
    query: { from: '2027-01-01', to: '2027-03-31' },
  })
  return (box: string) => {
    const row = found.boxes.find((b) => b.box === box)
    return [row?.amountFils, row?.vatFils]
  }
}
const books = async (company: TestCompany) => {
  const { trialBalance } = await company.owner.call(ledgerApi.statements, {
    query: { from: '2027-01-01', to: '2027-12-31' },
  })
  expect(trialBalance.reduce((s, r) => s + r.debitFils - r.creditFils, 0)).toBe(0)
  return (code: string) => {
    const row = trialBalance.find((r) => r.code === code)
    return row ? row.debitFils - row.creditFils : 0
  }
}

describe('reverse charge and imports', () => {
  it('declares imported goods in box 6 and claims them in box 10, and owes the supplier only the price', async () => {
    const { company, supplierId } = await registered()
    const id = await bill(company, supplierId, 'IMP-1', 'goods_import', 100_000)
    let box = await boxes(company)
    expect(box('6')).toEqual([100_000, 5_000])
    expect(box('10')).toEqual([100_000, 5_000])
    expect(box('9')).toEqual([0, 0])
    expect(box('14')[1]).toBe(0)
    let of = await books(company)
    expect([of('2000'), of('2200'), of('1500'), of('6900')]).toEqual([-100_000, -5_000, 5_000, 100_000])

    // Half goes back: an adjustment to imports.
    const detail = await company.owner.call(purchasingApi.bill, { params: { id } })
    await company.owner.call(purchasingApi.creditBill, {
      params: { id },
      body: {
        number: 'CR-1',
        date: '2027-01-01',
        reason: 'Half sent back',
        lines: [{ billLineId: detail.lines[0]?.id as string, netFils: 50_000, vatFils: 0 }],
      },
    })
    await t.drainEvents()
    box = await boxes(company)
    expect(box('7')).toEqual([-50_000, -2_500])
    expect(box('10')).toEqual([50_000, 2_500])
    of = await books(company)
    expect([of('2000'), of('2200'), of('1500'), of('6900')]).toEqual([-50_000, -2_500, 2_500, 50_000])
  })

  it('puts a service from abroad in box 3, and makes VAT that cannot be claimed part of the cost', async () => {
    const { company, supplierId } = await registered()
    await bill(company, supplierId, 'SVC-1', 'services', 20_000, false)
    const box = await boxes(company)
    expect(box('3')).toEqual([20_000, 1_000])
    expect(box('10')).toEqual([0, 0])
    expect(box('14')[1]).toBe(1_000)
    const of = await books(company)
    expect([of('2000'), of('2200'), of('1500'), of('6900')]).toEqual([-20_000, -1_000, 0, 21_000])
    const file = await company.owner.call(taxApi.auditFile, {
      query: { from: '2027-01-01', to: '2027-03-31' },
    })
    expect(file.content).toContain('200.00,10.00,RC')
  })

  it('refuses VAT on a bill whose VAT the business declares itself', async () => {
    const { company, supplierId } = await registered()
    await expect(
      company.owner.call(purchasingApi.postBill, {
        body: {
          supplierId,
          number: 'X',
          date: '2027-01-01',
          reverseCharge: 'services',
          lines: [{ account: 'other', description: 'x', netFils: 100, vatFils: 5 }],
        },
      }),
    ).rejects.toMatchObject({ code: 'invalid_input' })
  })
})

describe('VAT on fees taken out of payouts', () => {
  it('is claimed in the return, once', async () => {
    const { company } = await registered()
    const settled = {
      settlementId: newId(),
      provider: 'Delivery app',
      date: '2027-01-01',
      grossFils: 100_000,
      feeFils: 20_000,
      feeVatFils: 1_000,
      netFils: 79_000,
      paymentIds: [],
    }
    for (let i = 0; i < 2; i++) await t.as(company, (ctx) => ctx.emit('payments.settled', settled))
    await t.drainEvents()
    const box = await boxes(company)
    expect(box('9')).toEqual([20_000, 1_000])
    expect((await books(company))('1500')).toBe(1_000)
  })
})
