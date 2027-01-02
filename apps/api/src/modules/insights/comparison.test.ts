import { comparisonApi as api } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { workOutComparison } from './application/comparison.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const at = (day: string) => t.clock.set(new Date(`${day}T10:00:00+04:00`).toISOString())

/** A month of bills, written straight into the copies that reports read. */
async function trade(c: TestCompany, bills: number, netEach: number, discountEach = 0) {
  await t.as(c, async (ctx) => {
    const rows = Array.from({ length: bills }, () => {
      const id = newId()
      return {
        id,
        companyId: c.companyId,
        branchId: c.branchId,
        doc: 'invoice' as const,
        invoiceId: id,
        number: id,
        businessDay: '2027-02-10',
        issuedAt: '2027-02-10T10:00:00Z',
        hour: 14,
        channel: 'waiter',
        netFils: netEach,
        discountFils: discountEach,
        serviceChargeFils: 0,
        municipalityFeeFils: 0,
        vatFils: 0,
        roundingFils: 0,
        totalFils: netEach,
      }
    })
    await ctx.tx.insertInto('insights.sale').values(rows).execute()
  })
}

async function member(netEach: number, { agreed = true, bills = 60 } = {}) {
  at('2027-03-01')
  const c = await t.company()
  await t.drainEvents()
  await trade(c, bills, netEach)
  if (agreed) await c.owner.call(api.agree, { body: { agreed: true } })
  return c
}

const workOut = async (companies: readonly TestCompany[], day = '2027-03-03') => {
  at(day)
  for (const c of companies) await t.as(c, (ctx) => workOutComparison(ctx))
}

describe('how we compare', () => {
  it('shows nothing until ten others agreed, then the middle and no single figure', async () => {
    const me = await member(10_000)
    const nine: TestCompany[] = []
    for (let i = 0; i < 9; i++) nine.push(await member(2_000 + i * 1_000))
    const outsider = await member(999_999, { agreed: false })
    await workOut([me, ...nine, outsider])
    at('2027-03-06')
    const few = await me.owner.call(api.comparison)
    expect(few.month).toBe('2027-02')
    expect(few.groups[0]?.rows.find((r) => r.metric === 'avg_bill')).toEqual({
      metric: 'avg_bill',
      yours: 10_000,
      others: null,
    })

    const tenth = await member(11_000)
    await workOut([tenth], '2027-03-04')
    at('2027-03-06')
    const enough = await me.owner.call(api.comparison)
    const bill = enough.groups[0]?.rows.find((r) => r.metric === 'avg_bill')
    // 2,000 to 11,000 by thousands. The one who did not agree is not in it, and neither are we.
    expect(bill?.others).toEqual({ low: 4_300, middle: 6_500, high: 8_800 })
    expect(enough.groups[0]).toMatchObject({ venueType: 'restaurant', emirate: 'DXB' })
    // The whole answer holds no company and no name.
    expect(JSON.stringify(enough)).not.toContain(tenth.companyId)
    await expect(outsider.owner.call(api.comparison)).resolves.toMatchObject({ agreed: false, groups: [] })
  }, 60_000)

  it('counts a bill issued again for its buyer once', async () => {
    const c = await member(5_000)
    await t.as(c, async (ctx) => {
      const first = await ctx.tx.selectFrom('insights.sale').selectAll().limit(1).executeTakeFirstOrThrow()
      const { createdAt: _, updatedAt: __, rowVersion: ___, ...bill } = first
      const credit = newId()
      const again = newId()
      await ctx.tx
        .insertInto('insights.sale')
        .values([
          {
            ...bill,
            id: credit,
            invoiceId: bill.invoiceId,
            doc: 'credit_note',
            netFils: -5_000,
            totalFils: -5_000,
          },
          { ...bill, id: again, invoiceId: again, number: again, replacesInvoiceId: bill.invoiceId },
        ])
        .execute()
    })
    await workOut([c])
    const row = await t.as(c, (ctx) =>
      ctx.tx.selectFrom('insights.comparisonFigure').select('avgBillFils').executeTakeFirstOrThrow(),
    )
    expect(row.avgBillFils).toBe(5_000)
  })

  it('takes the figures out when a company takes its yes back', async () => {
    const me = await member(5_000)
    await workOut([me])
    await me.owner.call(api.agree, { body: { agreed: false } })
    const left = await t.as(me, (ctx) =>
      ctx.tx.selectFrom('insights.comparisonFigure').select('id').execute(),
    )
    expect(left).toEqual([])
    expect(await me.owner.call(api.comparison)).toMatchObject({ agreed: false })
  })

  it('leaves out a venue with too little to say, and is worked out once', async () => {
    const small = await member(5_000, { bills: 49 })
    const other = await member(5_000)
    await workOut([small, other])
    await workOut([other])
    const count = (c: TestCompany) =>
      t.as(
        c,
        async (ctx) => (await ctx.tx.selectFrom('insights.comparisonFigure').select('id').execute()).length,
      )
    expect(await count(small)).toBe(0)
    expect(await count(other)).toBe(1)
  })

  it('lets only whoever may manage the company agree', async () => {
    const c = await member(5_000, { agreed: false })
    const manager = await t.person(c, 'manager')
    await expect(manager.call(api.agree, { body: { agreed: true } })).rejects.toMatchObject({
      code: 'forbidden',
    })
  })
})
