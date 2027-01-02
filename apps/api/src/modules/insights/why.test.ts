import {
  CUSTOM_GROUPS,
  floorApi,
  type InsightReport,
  insightsApi,
  orderingApi,
  paymentsApi,
  REPORT_KINDS,
  type ReportKind,
  whyColumns,
} from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { seedMenu } from '../../../test/menu-fixture.ts'
import { counterOrder, giveTrn } from '../../../test/payments-fixture.ts'

const id = () => crypto.randomUUID()
const RANGE = { from: '2027-01-08', to: '2027-01-09' }

let t: TestApp
let co: TestCompany
let menu: Awaited<ReturnType<typeof seedMenu>>

async function pay(checkId: string, method: 'cash' | 'bank_transfer', part?: number) {
  const check = await co.owner.call(paymentsApi.check, { params: { id: checkId } })
  const amountFils = part ?? (method === 'cash' ? check.cashDueFils : check.openFils)
  return co.owner.call(paymentsApi.pay, {
    params: { id: checkId },
    body: { paymentId: id(), method, amountFils, ...(method === 'cash' ? {} : { detail: 'TRF 1' }) },
  })
}

/** An evening with counter and table bills, cash and cards, a discount and money given back, over two days. */
async function evening() {
  t.clock.set('2027-01-08T09:00:00Z')
  await co.owner.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 10_000 } })
  const tables = await co.owner.call(floorApi.listTables)

  const first = await counterOrder(co.owner, [
    { menuItemId: menu.items.margherita, qty: 2_000 },
    { menuItemId: menu.items.latte, qty: 3_000 },
  ])
  await pay(first.checkId, 'cash')

  t.clock.set('2027-01-08T16:00:00Z')
  const seated = await co.owner.call(orderingApi.openOrder, {
    body: { channel: 'waiter', tableIds: [tables[0]?.id ?? ''], covers: 3 },
  })
  const full = await co.owner.call(orderingApi.addLines, {
    params: { id: seated.id },
    body: { lines: [{ menuItemId: menu.items.margherita, qty: 3_000 }], send: true },
  })
  await co.owner.call(orderingApi.addDiscount, {
    params: { id: seated.id },
    body: { kind: 'percent', value: 1_000, reason: 'A long wait' },
  })
  await pay(full.checks[0]?.id as string, 'bank_transfer')

  t.clock.set('2027-01-09T09:00:00Z')
  const third = await counterOrder(co.owner, [{ menuItemId: menu.items.latte, qty: 1_000 }])
  const paid = await pay(third.checkId, 'bank_transfer')
  const fourth = await counterOrder(co.owner, [{ menuItemId: menu.items.margherita, qty: 1_000 }])
  await pay(fourth.checkId, 'cash')
  await co.owner.call(paymentsApi.refund, {
    params: { id: paid.invoiceId as string },
    body: { refundId: id(), reason: 'Cold coffee' },
  })
  await t.drainEvents()
}

beforeAll(async () => {
  t = await createTestApp()
  co = await t.company()
  await giveTrn(co)
  menu = await seedMenu(t, co)
  await co.owner.call(floorApi.quickSetup, { body: { areas: [{ name: 'Hall', count: 2, seats: 4 }] } })
  await evening()
}, 120_000)
afterAll(() => t.close())

/** Every figure of a report that has a "why", with the bills it must be made of. */
async function everyFigure(report: ReportKind, extra: { by?: (typeof CUSTOM_GROUPS)[number] } = {}) {
  const shown: InsightReport = await co.owner.call(insightsApi.report, {
    params: { report },
    query: { ...RANGE, compare: 'none', ...extra },
  })
  const wanted = whyColumns(report, extra.by)
  let checked = 0
  for (const [i, column] of shown.columns.entries()) {
    if (!wanted.includes(column.key)) continue
    const figures = [
      ...shown.rows.map((row) => ({ key: row.key as string | undefined, cell: row.values[i] })),
      { key: undefined, cell: shown.totals[i] },
    ]
    for (const { key, cell } of figures) {
      if (typeof cell !== 'number') continue
      const answer = await co.owner.call(insightsApi.why, {
        query: { ...RANGE, ...extra, report, column: column.key, ...(key === undefined ? {} : { key }) },
      })
      const label = `${report} ${extra.by ?? ''} ${column.key} ${key ?? 'total'}`
      expect([label, answer.value]).toEqual([label, cell])
      expect([label, answer.rows.reduce((n, r) => n + r.value, answer.restValue)]).toEqual([label, cell])
      checked += 1
    }
  }
  return checked
}

describe('why a figure is what it is', () => {
  it('opens every money, count and quantity figure of every report into bills that add up to it', async () => {
    const reports = REPORT_KINDS.filter((k) => k !== 'custom' && whyColumns(k).length > 0)
    let checked = 0
    for (const report of reports) checked += await everyFigure(report)
    // Far more than the rows of one report: each report was really read.
    expect(checked).toBeGreaterThan(100)
  })

  it('does the same for reports somebody put together', async () => {
    for (const by of CUSTOM_GROUPS) expect(await everyFigure('custom', { by })).toBeGreaterThan(0)
  })

  it('shows what was on a bill', async () => {
    const answer = await co.owner.call(insightsApi.why, {
      query: { ...RANGE, report: 'days', column: 'total' },
    })
    const bill = await co.owner.call(insightsApi.whyBill, { params: { id: answer.rows[0]?.saleId ?? '' } })
    expect(bill.totalFils).toBe(answer.rows[0]?.value)
    expect(bill.lines.length).toBeGreaterThan(0)
  })

  it('keeps costs from people who may not see them, and everything from a waiter or another company', async () => {
    const answer = await co.owner.call(insightsApi.why, {
      query: { ...RANGE, report: 'days', column: 'net' },
    })
    const saleId = answer.rows[0]?.saleId ?? ''
    const waiter = await t.person(co, 'waiter')
    await expect(
      waiter.call(insightsApi.why, { query: { ...RANGE, report: 'days', column: 'net' } }),
    ).rejects.toMatchObject({ code: 'forbidden' })
    const accountant = await t.person(co, 'accountant')
    await expect(
      accountant.call(insightsApi.why, { query: { ...RANGE, report: 'items', column: 'cost' } }),
    ).resolves.toBeDefined()
    const other = await t.company()
    await expect(other.owner.call(insightsApi.whyBill, { params: { id: saleId } })).rejects.toMatchObject({
      code: 'not_found',
    })
    await expect(
      co.owner.call(insightsApi.why, { query: { ...RANGE, report: 'days', column: 'average' } }),
    ).rejects.toMatchObject({ code: 'not_found' })
  })
})
