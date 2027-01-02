import { ledgerApi, partnersApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { PASSWORD_ONLY } from '../../platform/actor.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const at = (day: string) => t.clock.set(new Date(`${day}T10:00:00+04:00`).toISOString())

async function fresh() {
  at('2027-03-10')
  const company = await t.company()
  await t.drainEvents()
  return company
}

/** A cost of the month, so that the month has a result that is easy to follow. */
async function cost(c: TestCompany, date: string, fils: number) {
  const accounts = await c.owner.call(ledgerApi.accounts)
  const rent = accounts.find((a) => a.code === '6100')
  await c.owner.call(ledgerApi.addExpense, {
    body: { date, accountId: rent?.id ?? '', grossFils: fils, paidFrom: 'bank', branchId: c.branchId },
  })
}
const partner = (c: TestCompany, name: string, shareBp: number, userId: string | null = null) =>
  c.owner.call(partnersApi.add, { body: { name, shareBp, userId, fromMonth: '2027-01' } })

describe('partners', () => {
  it('needs the password, not a till PIN, for anything of the partners', () => {
    expect(PASSWORD_ONLY.has('ledger.partners')).toBe(true)
  })

  it('shares each month’s result and keeps what was paid out', async () => {
    const c = await fresh()
    const ali = await partner(c, 'Ali', 6000)
    const sara = await partner(c, 'Sara', 4000)
    await cost(c, '2027-01-15', 10_000)
    await cost(c, '2027-02-15', 30_001)
    await c.owner.call(partnersApi.pay, {
      params: { id: ali.id },
      body: { date: '2027-02-20', kind: 'paid_out', amountFils: 5_000, money: 'bank' },
    })
    const feb = await c.owner.call(partnersApi.statement, {
      params: { id: ali.id },
      query: { month: '2027-02' },
    })
    expect(feb).toMatchObject({
      // The books of February are not closed, so it can still change.
      soFar: true,
      openingFils: -6_000,
      thisMonth: { profitFils: -30_001, shareFils: -18_001, paidOutFils: 5_000, balanceFils: -29_001 },
    })
    const other = await c.owner.call(partnersApi.statement, {
      params: { id: sara.id },
      query: { month: '2027-02' },
    })
    // Together the two shares are the whole of the month, to the fils.
    expect(other.thisMonth.shareFils + feb.thisMonth.shareFils).toBe(-30_001)
    expect((await c.owner.call(partnersApi.list)).unassignedOutFils).toBe(0)
    const now = await c.owner.call(partnersApi.statement, { params: { id: ali.id }, query: {} })
    expect(now).toMatchObject({ month: '2027-03', soFar: true })
  })

  it('never shares more than all of it, and keeps a past month’s share when it changes', async () => {
    const c = await fresh()
    const ali = await partner(c, 'Ali', 6000)
    await expect(partner(c, 'Sara', 4001)).rejects.toMatchObject({ code: 'partner_shares_over' })
    const tries = await Promise.allSettled([partner(c, 'Sara', 4000), partner(c, 'Omar', 4000)])
    expect(tries.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected'])
    await cost(c, '2027-01-15', 10_000)
    await c.owner.call(partnersApi.share, {
      params: { id: ali.id },
      body: { fromMonth: '2027-03', shareBp: 5000 },
    })
    const jan = await c.owner.call(partnersApi.statement, {
      params: { id: ali.id },
      query: { month: '2027-01' },
    })
    expect(jan.thisMonth.shareBp).toBe(6000)
    expect((await c.owner.call(partnersApi.list)).partners.find((p) => p.id === ali.id)?.shareBp).toBe(5000)
    await expect(
      c.owner.call(partnersApi.share, {
        params: { id: ali.id },
        body: { fromMonth: '2027-01', shareBp: 7000 },
      }),
    ).rejects.toMatchObject({ code: 'partner_shares_over' })
  })

  it('books a payment once, and takes a mistake back by the opposite entry', async () => {
    const c = await fresh()
    const ali = await partner(c, 'Ali', 10_000)
    await c.owner.call(partnersApi.pay, {
      params: { id: ali.id },
      body: { date: '2027-03-09', kind: 'paid_out', amountFils: 7_000, money: 'cash_safe' },
    })
    const drawings = async () => {
      const s = await c.owner.call(ledgerApi.statements, { query: { from: '2027-03-01', to: '2027-03-31' } })
      return s.balanceSheet.find((r) => r.code === '3010')?.amountFils ?? 0
    }
    expect(Math.abs(await drawings())).toBe(7_000)
    const [payment] = (await c.owner.call(partnersApi.statement, { params: { id: ali.id }, query: {} }))
      .payments
    const id = payment?.id ?? ''
    await c.owner.call(partnersApi.cancelPayment, { params: { id } })
    await expect(c.owner.call(partnersApi.cancelPayment, { params: { id } })).rejects.toMatchObject({
      code: 'already_cancelled',
    })
    expect(await drawings()).toBe(0)
    const after = await c.owner.call(partnersApi.statement, { params: { id: ali.id }, query: {} })
    expect(after.thisMonth.paidOutFils).toBe(0)
    expect(after.payments[0]?.cancelled).toBe(true)
  })

  it('follows the journal: a reversed entry leaves the statement, and closed months keep their share', async () => {
    const c = await fresh()
    const ali = await partner(c, 'Ali', 10_000)
    await c.owner.call(partnersApi.pay, {
      params: { id: ali.id },
      body: { date: '2027-03-09', kind: 'paid_out', amountFils: 900, money: 'bank' },
    })
    const journal = await c.owner.call(ledgerApi.journal, { query: { from: '2027-03-01', to: '2027-03-31' } })
    const entry = journal.items.find((e) => e.sourceType === 'partner')
    await c.owner.call(ledgerApi.reverseEntry, {
      params: { id: entry?.id ?? '' },
      body: { date: '2027-03-10' },
    })
    const after = await c.owner.call(partnersApi.statement, { params: { id: ali.id }, query: {} })
    expect(after.thisMonth.paidOutFils).toBe(0)
    await c.owner.call(ledgerApi.closePeriod, { body: { through: '2027-02-28' } })
    await expect(
      c.owner.call(partnersApi.share, { params: { id: ali.id }, body: { fromMonth: '2027-02', shareBp: 1 } }),
    ).rejects.toMatchObject({ code: 'partner_month_closed' })
    const feb = await c.owner.call(partnersApi.statement, {
      params: { id: ali.id },
      query: { month: '2027-02' },
    })
    expect(feb.soFar).toBe(false)
  })

  it('lets a partner see their own statement and nothing else', async () => {
    const c = await fresh()
    const signedIn = await t.person(c, 'partner', { name: 'Ali' })
    const ali = await partner(c, 'Ali', 5000, signedIn.userId)
    const sara = await partner(c, 'Sara', 5000)
    const mine = await signedIn.call(partnersApi.mine, { query: {} })
    expect(mine.map((s) => s.partnerId)).toEqual([ali.id])
    await expect(signedIn.call(partnersApi.list)).rejects.toMatchObject({ code: 'forbidden' })
    await expect(
      signedIn.call(partnersApi.statement, { params: { id: sara.id }, query: {} }),
    ).rejects.toMatchObject({ code: 'forbidden' })
    await expect(
      signedIn.call(ledgerApi.statements, { query: { from: '2027-03-01', to: '2027-03-31' } }),
    ).rejects.toMatchObject({ code: 'forbidden' })
    const manager = await t.person(c, 'manager')
    await expect(manager.call(partnersApi.list)).rejects.toMatchObject({ code: 'forbidden' })
    const other = await fresh()
    await expect(
      other.owner.call(partnersApi.statement, { params: { id: ali.id }, query: {} }),
    ).rejects.toMatchObject({ code: 'not_found' })
  })
})
