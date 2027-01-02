import { identityApi, ledgerApi, purchasingApi, taxApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { applyPayment } from '../src/modules/ordering/index.ts'
import { Client, createTestApp, type TestApp, type TestCompany } from './harness.ts'
import { seedMenu } from './menu-fixture.ts'
import { counterOrder } from './payments-fixture.ts'

/**
 * A month of a group with two companies, as the accountant goes through it: sales, the card payout, supplier bills and
 * their payment, rent, an advance, payroll, the VAT of each. Each company's books must balance and hold its own money.
 */

let t: TestApp
let dubai: TestCompany
let sharjah: TestCompany
let second: string
const sales = { dubai: 0, sharjah: 0 }

beforeAll(async () => {
  t = await createTestApp()
  dubai = await t.company({ address: 'Marina Walk 1', tradeLicenceNo: 'CN-1' })
  const { owner } = dubai
  await owner.call(identityApi.updateCompany, {
    body: { name: 'Palm', legalName: 'Palm LLC', trn: '100000000000003', language: 'en' },
  })
  second = newId()
  await owner.call(identityApi.saveLegalEntity, {
    params: { id: second },
    body: { name: 'Palm Sharjah LLC', trn: '100000000000013', emirate: 'SHJ', tradeLicenceNo: 'SHJ-9' },
  })
  const branch = await owner.call(identityApi.createBranch, {
    body: { name: 'Majaz', emirate: 'SHJ', venueTypes: ['restaurant'], address: 'Buheira Corniche' },
  })
  sharjah = {
    companyId: dubai.companyId,
    branchId: branch.id,
    owner: new Client(t.app, { token: owner.token ?? '', branchId: branch.id }),
  }
  await owner.call(identityApi.moveBranch, {
    params: { id: branch.id },
    body: { entityId: second, from: '2027-01-01' },
  })
  await t.drainEvents()

  const menu = await seedMenu(t, dubai)
  const card: string[] = []
  for (const [at, who] of [
    [dubai, 'dubai'],
    [sharjah, 'sharjah'],
  ] as const) {
    const qty = who === 'dubai' ? 1_000 : 2_000
    const order = await counterOrder(at.owner, [{ menuItemId: menu.items.margherita, qty }])
    const paymentId = newId()
    // The card machine's answer, as the payments module books it.
    await t.as(at, (ctx) =>
      applyPayment(ctx, order.checkId, {
        paymentId,
        method: 'card',
        amountFils: order.totalFils,
        tipFils: 0,
      }),
    )
    card.push(paymentId)
    sales[who] = order.totalFils
  }
  await t.drainEvents()
  // One payout of the card machine for both branches.
  const gross = sales.dubai + sales.sharjah
  await t.as(dubai, (ctx) =>
    ctx.emit('payments.settled', {
      settlementId: newId(),
      provider: 'Card company',
      date: '2027-01-01',
      grossFils: gross,
      feeFils: 300,
      feeVatFils: 0,
      netFils: gross - 300,
      paymentIds: card,
      method: 'card',
    }),
  )

  const supplierId = newId()
  await owner.call(purchasingApi.saveSupplier, {
    params: { id: supplierId },
    body: { name: 'Clean Co', trn: '100123456700003' },
  })
  const accounts = await owner.call(ledgerApi.accounts)
  for (const [at, netFils] of [
    [dubai, 10_000],
    [sharjah, 30_000],
  ] as const) {
    await at.owner.call(purchasingApi.postBill, {
      body: {
        supplierId,
        number: `C-${netFils}`,
        date: '2027-01-01',
        lines: [{ account: 'cleaning', description: 'Cleaning', netFils, vatFils: netFils / 20 }],
      },
    })
    await owner.call(ledgerApi.addExpense, {
      body: {
        date: '2027-01-01',
        accountId: accounts.find((a) => a.key === 'rent')?.id ?? '',
        grossFils: netFils * 10,
        paidFrom: 'bank',
        branchId: at.branchId,
      },
    })
  }
  await t.drainEvents()
  const bills = await owner.call(ledgerApi.openBills)
  await owner.call(ledgerApi.pay, {
    body: {
      date: '2027-01-01',
      method: 'bank',
      bills: bills.map((b) => ({ billId: b.id, amountFils: b.openFils })),
    },
  })

  const payrollId = newId()
  await t.as(dubai, async (ctx) => {
    await ctx.emit('people.advance_paid', {
      advanceId: newId(),
      staffId: newId(),
      amountFils: 20_000,
      paidOn: '2027-01-01',
      branchId: sharjah.branchId,
    })
  })
  await t.drainEvents()
  await t.as(dubai, (ctx) =>
    ctx.emit('people.payroll_approved', {
      payrollId,
      month: '2027-01',
      grossFils: 400_000,
      deductionsFils: 20_000,
      netFils: 380_000,
      gratuityFils: 12_000,
      employerPensionFils: 4_000,
      byBranch: [
        { branchId: dubai.branchId, grossFils: 100_000 },
        { branchId: sharjah.branchId, grossFils: 300_000 },
      ],
      dueOn: '2027-01-01',
      advancesRepaidFils: 20_000,
    }),
  )
  await t.drainEvents()
  await t.as(dubai, (ctx) =>
    ctx.emit('people.payroll_paid', { payrollId, paidOn: '2027-01-01', netFils: 380_000 }),
  )
  await t.drainEvents()
})
afterAll(() => t.close())

const books = async (entityId: string) => {
  const s = await dubai.owner.call(ledgerApi.statements, {
    query: { from: '2027-01-01', to: '2027-01-31', entityId },
  })
  const debit = s.trialBalance.reduce((sum, r) => sum + r.debitFils, 0)
  const credit = s.trialBalance.reduce((sum, r) => sum + r.creditFils, 0)
  const of = (code: string) =>
    s.trialBalance.filter((r) => r.code === code).reduce((sum, r) => sum + r.debitFils - r.creditFils, 0)
  return { ...s, balanced: debit === credit && debit > 0, of }
}

describe('a month of two companies', () => {
  it('leaves each company with books that balance and hold only its own money', async () => {
    const a = await books(dubai.companyId)
    const b = await books(second)
    expect([a.balanced, b.balanced]).toEqual([true, true])
    for (const [one, sold, bill] of [
      [a, sales.dubai, 10_500],
      [b, sales.sharjah, 31_500],
    ] as const) {
      // Nothing of the other company's is left waiting here, and nothing of this one's is missing.
      expect([one.of('1200'), one.of('2000'), one.of('2100'), one.of('1300')]).toEqual([0, 0, 0, 0])
      // The advance was lent by Sharjah, so its repayment comes off what Sharjah pays out.
      const wages = one === a ? 100_000 : 280_000
      const advance = one === a ? 0 : 20_000
      const fee = one === a ? 100 : 200
      const rent = one === a ? 100_000 : 300_000
      expect(one.of('1100')).toBe(sold - fee - rent - bill - wages - advance)
    }
    // What both hold together is what the business holds.
    const all = await dubai.owner.call(ledgerApi.statements, {
      query: { from: '2027-01-01', to: '2027-01-31' },
    })
    const bank = all.trialBalance.find((r) => r.code === '1100')
    expect((bank?.debitFils ?? 0) - (bank?.creditFils ?? 0)).toBe(a.of('1100') + b.of('1100'))
    expect(a.profitFils + b.profitFils).toBe(all.profitFils)
    for (const one of [a, b]) {
      const net = one.balanceSheet.reduce(
        (s, r) => s + (r.type === 'asset' ? r.amountFils : -r.amountFils),
        0,
      )
      expect(net).toBe(one.earningsFils)
      expect(one.cashFlow.closingFils).toBe(one.of('1100') + one.of('1010') + one.of('1020'))
    }
  })

  it('files each company its own VAT, pays it, and closes the month', async () => {
    for (const entityId of [undefined, second]) {
      const vat = await dubai.owner.call(taxApi.vatReturn, {
        query: { from: '2027-01-01', to: '2027-01-31', ...(entityId ? { entityId } : {}) },
      })
      const box = (n: string) => vat.boxes.find((x) => x.box === n)?.vatFils ?? 0
      const company = await books(entityId ?? dubai.companyId)
      // The return and the books of the company say the same.
      expect(box('12')).toBe(-company.of('2200'))
      expect(box('13')).toBe(company.of('1500'))
      await dubai.owner.call(ledgerApi.recordVatPayment, {
        body: {
          periodTo: '2026-12-31',
          ...(entityId ? { entityId } : {}),
          date: '2027-01-01',
          amountFils: box('14'),
          claimedFils: box('13'),
        },
      })
      const after = await books(entityId ?? dubai.companyId)
      expect([after.of('2200'), after.of('1500'), after.balanced]).toEqual([0, 0, true])
    }
    await dubai.owner.call(ledgerApi.answerAccruals, {
      body: { month: '2027-01', branchId: null, items: [] },
    })
    const { steps } = await dubai.owner.call(ledgerApi.monthEnd, { query: { month: '2027-01' } })
    const open = steps.filter((s) => !s.done).map((s) => s.key)
    expect(open.filter((k) => k !== 'over' && k !== 'bank_imported')).toEqual([])
  })
})
