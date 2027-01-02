import { identityApi, ledgerApi, taxApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { feeProfile, issueInvoice } from '../tax/index.ts'
import { warnOverdue } from './application/house-accounts.ts'
import { chargeHouseAccount } from './index.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const id = () => crypto.randomUUID()
const registered = async () => {
  t.clock.set('2027-01-01T08:00:00Z')
  const company = await t.company({ address: 'Marina Walk 1' })
  await company.owner.call(identityApi.updateCompany, {
    body: { name: 'Palm', legalName: 'Palm LLC', trn: '100000000000003', language: 'en' },
  })
  return company
}
const account = async (company: TestCompany, extra: Record<string, unknown> = {}) => {
  const accountId = id()
  await company.owner.call(ledgerApi.saveHouseAccount, {
    params: { id: accountId },
    body: { name: `Creek Offices ${accountId.slice(0, 6)}`, limitFils: 500_000, termsDays: 30, ...extra },
  })
  return accountId
}
const charge = (
  company: TestCompany,
  accountId: string,
  amountFils: number,
  paymentId = id(),
  number = '1',
) =>
  t.as(company, (ctx) =>
    chargeHouseAccount(ctx, { accountId, paymentId, amountFils, number, date: '2027-01-01' }),
  )
const one = async (company: TestCompany, accountId: string) =>
  (await company.owner.call(ledgerApi.houseAccounts)).find((a) => a.id === accountId)
const receive = (company: TestCompany, accountId: string, amountFils: number, extra: object = {}) =>
  company.owner.call(ledgerApi.receiveFromAccount, {
    params: { id: accountId },
    body: { date: '2027-01-01', method: 'bank', amountFils, ...extra },
  })
const balanceOf = async (company: TestCompany, code: string) => {
  const s = await company.owner.call(ledgerApi.statements, {
    query: { from: '2027-01-01', to: '2027-12-31' },
  })
  expect(s.trialBalance.reduce((sum, r) => sum + r.debitFils - r.creditFils, 0)).toBe(0)
  const row = s.trialBalance.find((r) => r.code === code)
  return row ? row.debitFils - row.creditFils : 0
}

describe('customers who pay later', () => {
  it('holds the limit when two tills charge the same account at once', async () => {
    const company = await registered()
    const accountId = await account(company)
    const both = await Promise.allSettled([
      charge(company, accountId, 300_000),
      charge(company, accountId, 300_000),
    ])
    expect(both.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect(both.find((r) => r.status === 'rejected')).toMatchObject({
      reason: { code: 'over_credit_limit', details: { availableFils: 200_000 } },
    })
    expect((await one(company, accountId))?.owedFils).toBe(300_000)
    const blocked = await account(company, { blocked: true })
    await expect(charge(company, blocked, 100)).rejects.toMatchObject({ code: 'account_blocked' })
    await expect(charge(company, null as never, 100)).rejects.toMatchObject({ code: 'account_required' })
  })

  it('pays several invoices with one payment, oldest first, and never more than is owed', async () => {
    const company = await registered()
    const accountId = await account(company, { limitFils: null })
    for (const [number, amount, date] of [
      ['OLD-1', 10_000, '2026-10-01'],
      ['OLD-2', 20_000, '2026-12-20'],
    ] as const) {
      await company.owner.call(ledgerApi.addOpeningCharge, {
        params: { id: accountId },
        body: { number, date, amountFils: amount },
      })
    }
    await charge(company, accountId, 30_000)
    let found = await one(company, accountId)
    expect(found).toMatchObject({ owedFils: 60_000, overdueFils: 10_000 })
    expect(found?.ages).toMatchObject({ notDueFils: 50_000, days90Fils: 10_000 })

    await expect(receive(company, accountId, 60_001)).rejects.toMatchObject({ code: 'more_than_open' })
    await receive(company, accountId, 25_000)
    const statement = await company.owner.call(ledgerApi.accountStatement, { params: { id: accountId } })
    expect(statement.open.map((o) => [o.number, o.openFils])).toEqual([
      ['OLD-2', 5_000],
      ['1', 30_000],
    ])
    expect(statement.closingFils).toBe(35_000)
    found = await one(company, accountId)
    expect(found?.overdueFils).toBe(0)
    expect(await balanceOf(company, '1230')).toBe(35_000 - 30_000)
    // The sale itself is booked by the till's payment, which this test does not make.
    expect(await balanceOf(company, '1100')).toBe(25_000)
  })

  it('reopens the invoices a bounced cheque had paid', async () => {
    const company = await registered()
    const accountId = await account(company)
    await company.owner.call(ledgerApi.addOpeningCharge, {
      params: { id: accountId },
      body: { number: 'A-1', date: '2027-01-01', amountFils: 40_000 },
    })
    await receive(company, accountId, 40_000, {
      method: 'cheque',
      reference: '000311',
      chequeDate: '2027-01-20',
    })
    expect((await one(company, accountId))?.owedFils).toBe(0)
    const [cheque] = await company.owner.call(ledgerApi.listCheques)
    await company.owner.call(ledgerApi.settleCheque, {
      params: { id: cheque?.id as string, action: 'bounce' },
      body: { date: '2027-01-01' },
    })
    expect((await one(company, accountId))?.owedFils).toBe(40_000)
    const statement = await company.owner.call(ledgerApi.accountStatement, { params: { id: accountId } })
    expect(statement.lines.map((l) => [l.kind, l.amountFils])).toEqual([
      ['opening', 40_000],
      ['receipt', -40_000],
      ['returned', 40_000],
    ])
    expect(statement.open).toHaveLength(1)
    expect(await balanceOf(company, '1230')).toBe(40_000)
    expect(await balanceOf(company, '1250')).toBe(0)
  })

  it('reminds about what is late, and warns once a week', async () => {
    const company = await registered()
    const accountId = await account(company)
    await expect(
      company.owner.call(ledgerApi.recordReminder, { params: { id: accountId } }),
    ).rejects.toMatchObject({ code: 'nothing_overdue' })
    await company.owner.call(ledgerApi.addOpeningCharge, {
      params: { id: accountId },
      body: { number: 'A-2', date: '2026-10-01', amountFils: 40_000 },
    })
    await company.owner.call(ledgerApi.recordReminder, { params: { id: accountId } })
    expect((await one(company, accountId))?.remindedAt).not.toBeNull()
    await t.as(company, warnOverdue)
    await t.as(company, warnOverdue)
    const warned = await t.as(company, (ctx) =>
      ctx.tx
        .selectFrom('platform.notification')
        .select('id')
        .where('kind', '=', 'ledger.debt_overdue')
        .execute(),
    )
    expect(warned).toHaveLength(1)
  })

  it('keeps accounts of another company out of reach', async () => {
    const mine = await registered()
    const accountId = await account(mine)
    const other = await registered()
    expect(await other.owner.call(ledgerApi.houseAccounts)).toEqual([])
    await expect(charge(other, accountId, 100)).rejects.toMatchObject({ status: 404 })
    await expect(receive(other, accountId, 100)).rejects.toMatchObject({ status: 404 })
  })

  it('carries the invoice number and gives back what was refunded', async () => {
    const company = await registered()
    const accountId = await account(company)
    const paymentId = id()
    await charge(company, accountId, 10_500, paymentId, '7')
    await t.as(company, async (ctx) =>
      issueInvoice(ctx, {
        checkId: id(),
        orderId: null,
        orderNumber: '7',
        channel: 'waiter',
        guestId: null,
        staffId: null,
        tableName: 'T1',
        covers: 2,
        buyer: null,
        feeProfile: await feeProfile(ctx, { channel: 'waiter' }),
        lines: [
          {
            lineId: id(),
            menuItemId: null,
            name: 'Lunch',
            nameAr: 'غداء',
            type: 'food',
            qty: 1_000,
            soldBy: 'portion',
            unitPriceFils: 10_500,
            options: [],
            grossFils: 10_500,
            discountFils: 0,
            amountFils: 10_500,
            vatCategory: 'S',
            chargeable: true,
          },
        ],
        payments: [{ paymentId, method: 'house_account', amountFils: 10_500, tipFils: 0 }],
      }),
    )
    await t.drainEvents()
    const [invoice] = (await company.owner.call(taxApi.listInvoices)).items
    await t.as(company, (ctx) =>
      ctx.emit('payments.refunded', {
        refundId: id(),
        reason: 'Wrong bill',
        paymentId,
        purpose: 'check',
        referenceId: id(),
        method: 'house_account',
        amountFils: 4_000,
        tipFils: 0,
        guestId: null,
        staffId: null,
        shiftId: null,
        businessDay: '2027-01-01',
      }),
    )
    await t.drainEvents()
    const statement = await company.owner.call(ledgerApi.accountStatement, { params: { id: accountId } })
    expect(statement.open).toMatchObject([{ invoiceNumber: invoice?.number, openFils: 6_500 }])
    expect(statement.closingFils).toBe(6_500)
    expect((await one(company, accountId))?.owedFils).toBe(6_500)
    expect(await balanceOf(company, '1230')).toBe(6_500)
  })

  it('asks for exactly what is owed after a refund and then a bounced cheque', async () => {
    const company = await registered()
    const accountId = await account(company)
    const paymentId = id()
    await charge(company, accountId, 10_000, paymentId)
    await receive(company, accountId, 6_000, {
      method: 'cheque',
      reference: '000900',
      chequeDate: '2027-01-20',
    })
    await t.as(company, (ctx) =>
      ctx.emit('payments.refunded', {
        refundId: id(),
        reason: 'Part not served',
        paymentId,
        purpose: 'check',
        referenceId: id(),
        method: 'house_account',
        amountFils: 7_000,
        tipFils: 0,
        guestId: null,
        staffId: null,
        shiftId: null,
        businessDay: '2027-01-01',
      }),
    )
    await t.drainEvents()
    const [cheque] = await company.owner.call(ledgerApi.listCheques)
    await company.owner.call(ledgerApi.settleCheque, {
      params: { id: cheque?.id as string, action: 'bounce' },
      body: { date: '2027-01-01' },
    })
    const statement = await company.owner.call(ledgerApi.accountStatement, { params: { id: accountId } })
    expect(statement.closingFils).toBe(3_000)
    expect(statement.open.map((o) => o.openFils)).toEqual([3_000])
    // The 1,000 left over is used by an older invoice entered later, not asked for.
    await receive(company, accountId, 3_000)
    expect((await one(company, accountId))?.owedFils).toBe(0)
  })
})
