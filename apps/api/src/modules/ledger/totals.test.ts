import { ledgerApi } from '@mubinflow/contracts'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { accountIds } from './application/accounts.ts'
import { writeEntry } from './application/journal.ts'
import { balances, periodLines, profitNowFigures } from './application/reports.ts'

const entry = (key: string, [debit, credit]: [string, string], fils: number) => ({
  date: '2027-01-01',
  branchId: null,
  memoKey: 'manual' as const,
  sourceType: 'manual' as const,
  sourceKey: key,
  lines: [
    { accountId: debit, fils },
    { accountId: credit, fils: -fils },
  ],
})

let t: TestApp
let company: TestCompany
beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  // Money moved on scattered days of three months, some of it for the branch, and a wage bill over one month.
  const days = [
    '2027-01-01',
    '2027-01-17',
    '2027-01-31',
    '2027-02-01',
    '2027-02-14',
    '2027-02-28',
    '2027-03-01',
    '2027-03-09',
  ]
  await t.as(company, async (ctx) => {
    const accounts = await accountIds(ctx)
    for (const [i, date] of days.entries()) {
      for (const forBranchId of [company.branchId, null]) {
        const fils = (i + 1) * 1_000 + (forBranchId ? 7 : 0)
        await writeEntry(ctx, {
          date,
          branchId: forBranchId,
          memoKey: 'manual',
          sourceType: 'manual',
          sourceKey: `${date}/${forBranchId}`,
          lines: [
            { accountId: accounts.cash_safe, fils, branchId: forBranchId },
            { accountId: accounts.sales_food, fils: -fils, branchId: forBranchId },
          ],
        })
      }
    }
    await writeEntry(ctx, {
      date: '2027-02-28',
      branchId: null,
      memoKey: 'manual',
      sourceType: 'payroll',
      sourceKey: 'wages-feb',
      spread: { from: '2027-02-01', to: '2027-02-28' },
      lines: [
        { accountId: accounts.salaries, fils: 280_000 },
        { accountId: accounts.wages_payable, fils: -280_000 },
      ],
    })
  })
})
afterAll(() => t.close())

/** The plain way: every line of the stretch, added up. */
const fromLines = (range: { from?: string; to?: string; branchId?: string }) =>
  t.as(company, async ({ tx, companyId }) => {
    const { rows } = await sql<{ code: string; debit: number; credit: number }>`
      select a.code, sum(l.debit_fils)::int as debit, sum(l.credit_fils)::int as credit
        from ledger.line l join ledger.account a on a.id = l.account_id
       where l.company_id = ${companyId}
         and (${range.from ?? null}::date is null or l.date >= ${range.from ?? null}::date)
         and (${range.to ?? null}::date is null or l.date <= ${range.to ?? null}::date)
         and (${range.branchId ?? null}::uuid is null or l.for_branch_id = ${range.branchId ?? null}::uuid)
       group by a.code order by a.code`.execute(tx)
    return rows
  })

const edges = [
  undefined,
  '2027-01-01',
  '2027-01-02',
  '2027-01-31',
  '2027-02-01',
  '2027-02-27',
  '2027-02-28',
  '2027-03-01',
  '2027-03-31',
]

describe('balances from the monthly totals', () => {
  it('equal every line added up, however the stretch cuts the months', async () => {
    let compared = 0
    for (const from of edges) {
      for (const to of edges) {
        for (const branchId of [undefined, company.branchId]) {
          const range = {
            ...(from ? { from } : {}),
            ...(to ? { to } : {}),
            ...(branchId ? { branchId } : {}),
          }
          const got = await t.as(company, (ctx) => balances(ctx, range))
          expect(
            got.map(({ code, debit, credit }) => ({ code, debit, credit })),
            JSON.stringify(range),
          ).toEqual(await fromLines(range))
          compared += 1
        }
      }
    }
    expect(compared).toBe(edges.length * edges.length * 2)
  })

  it('stay right when the totals are worked out again', async () => {
    const before = await t.as(company, (ctx) => balances(ctx, {}))
    await t.as(company, ({ tx }) => sql`select ledger.recount_months()`.execute(tx))
    expect(await t.as(company, (ctx) => balances(ctx, {}))).toEqual(before)
  })
})

describe('totals while several write', () => {
  it('include what the same transaction has just written', async () => {
    const other = await t.company()
    const held = await t.as(other, async (ctx) => {
      const accounts = await accountIds(ctx)
      await writeEntry(ctx, entry(ctx.newId(), [accounts.cash_safe, accounts.sales_food], 500))
      return balances(ctx, {})
    })
    expect(held.map((b) => [b.code, b.debit - b.credit])).toEqual([
      ['1020', 500],
      ['4000', -500],
    ])
  })

  it('never keep two writers waiting for each other, whatever the order of their accounts', async () => {
    const other = await t.company()
    const accounts = await t.as(other, (ctx) => accountIds(ctx))
    const one: [string, string] = [accounts.cash_safe, accounts.sales_food]
    const two: [string, string] = [accounts.bank, accounts.sales_drinks]
    await Promise.all(
      Array.from({ length: 24 }, (_, i) =>
        t.as(other, async (ctx) => {
          // Two entries in one transaction, every second writer the other way round.
          for (const pair of i % 2 ? [one, two] : [two, one]) {
            await writeEntry(ctx, entry(ctx.newId(), pair, 100))
          }
        }),
      ),
    )
    const held = await t.as(other, (ctx) => balances(ctx, {}))
    expect(held.map((b) => Math.abs(b.debit - b.credit))).toEqual([2_400, 2_400, 2_400, 2_400])
  })
})

describe('profit read as sums', () => {
  it('counts a cost over a month for the asked days only, and the lines of the days', async () => {
    const figures = await t.as(company, (ctx) =>
      profitNowFigures(ctx, { from: '2027-02-08', to: '2027-02-14' }),
    )
    // 14 February: 5,000 and 5,007 sold. A quarter of February's wages.
    expect(figures).toMatchObject({ salesFils: 10_007, staffFils: 70_000, leftFils: -59_993 })
  })

  it('gives the newest lines first and no more than asked', async () => {
    const lines = await t.as(company, (ctx) => periodLines(ctx, { from: '2027-02-01', to: '2027-03-31' }, 3))
    expect(lines.map((l) => [l.date, l.amountFils])).toEqual([
      ['2027-03-09', expect.any(Number)],
      ['2027-03-09', expect.any(Number)],
      ['2027-03-01', expect.any(Number)],
    ])
    const all = await t.as(company, (ctx) => periodLines(ctx, { from: '2027-02-01', to: '2027-02-28' }, 500))
    expect(all.filter((l) => l.spreadFrom).map((l) => l.amountFils)).toEqual([280_000])
  })

  it('answers the same through the screen', async () => {
    const { periods } = await company.owner.call(ledgerApi.profitNow, { query: {} })
    expect(periods.map((p) => p.period)).toEqual(['today', 'week', 'month', 'last_month'])
  })
})
