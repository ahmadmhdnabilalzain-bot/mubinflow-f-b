import { insightsApi, REPORT_KINDS } from '@mubinflow/contracts'
import { sql } from 'kysely'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'

/**
 * Two years of a busy venue. The full measurement is a million sale lines:
 * MF_SCALE_LINES=1000000 npx vitest run apps/api/src/modules/insights/scale.test.ts
 */
const LINES = Number(process.env.MF_SCALE_LINES ?? 100_000)
const LINES_PER_BILL = 4
const BILLS = Math.round(LINES / LINES_PER_BILL)
const DAYS = 730
const FIRST = '2025-01-02'
const LAST = '2027-01-01'

let t: TestApp
let company: TestCompany

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  // Straight into the tables: the point is how fast they are read.
  await t.as(company, async (ctx) => {
    const { companyId } = ctx
    const branch = company.branchId
    const uuid = (expr: string) => sql.raw(`md5(${expr})::uuid`)
    await sql`
      insert into insights.sale (id, company_id, branch_id, doc, invoice_id, number, business_day, issued_at, hour,
        channel, order_id, table_name, covers, net_fils, discount_fils, service_charge_fils, municipality_fee_fils,
        vat_fils, rounding_fils, total_fils)
      select ${uuid("'s' || n")}, ${companyId}, ${branch}, 'invoice', ${uuid("'s' || n")}, 'A-' || n,
        d.day, d.day::timestamptz + interval '8 hours' + (n % 12) * interval '1 hour', 12 + n % 12,
        (array['waiter','counter','table_qr','takeaway','aggregator'])[1 + n % 5], ${uuid("'o' || n")},
        'T' || (n % 30), 2, 8000, 100, 0, 0, 400, 0, 8400
      from generate_series(1, ${BILLS}) n,
        lateral (select (${FIRST}::date + ((n::bigint * ${DAYS}) / ${BILLS + 1})::int) as day) d`.execute(
      ctx.tx,
    )
    await sql`
      insert into insights.sale_line (id, company_id, branch_id, sale_id, position, business_day, channel, line_id,
        menu_item_id, name, type, qty, gross_fils, discount_fils, net_fils, vat_fils, vat_category, cost_fils, costed)
      select ${uuid("s.number || '/' || i")}, s.company_id, s.branch_id, s.id, i, s.business_day, s.channel,
        ${uuid("'l' || s.number || '/' || i")}, ${uuid("'item' || ((hashtext(s.number) + i * 31) % 150)")},
        'Dish ' || ((hashtext(s.number) + i * 31) % 150),
        case when i = 0 then 'drink' else 'food' end, 1000, 2100, 25, 2000, 100, 'S', 600, true
      from insights.sale s, generate_series(0, ${LINES_PER_BILL - 1}) i`.execute(ctx.tx)
    await sql`
      insert into insights.tender (id, company_id, branch_id, source_type, source_id, business_day, method,
        amount_fils, tip_fils)
      select ${uuid("'t' || s.number")}, s.company_id, s.branch_id, 'sale', s.id, s.business_day,
        (array['cash','card'])[1 + (hashtext(s.number) & 1)], s.total_fils, 0
      from insights.sale s`.execute(ctx.tx)
    await sql`
      insert into insights.cost (id, company_id, branch_id, business_day, line_id, cost_fils)
      select id, company_id, branch_id, business_day, line_id, cost_fils from insights.sale_line`.execute(
      ctx.tx,
    )
  })
  // A real server does this by itself; a test database is too young for it.
  const admin = new pg.Client({ connectionString: t.app.services.config.adminDatabaseUrl as string })
  await admin.connect()
  await admin.query('vacuum analyze insights.sale, insights.sale_line, insights.tender, insights.cost')
  await admin.end()
}, 600_000)
afterAll(() => t.close())

async function timed(what: string, run: () => Promise<unknown>, limitMs: number) {
  const started = performance.now()
  await run()
  const took = Math.round(performance.now() - started)
  // biome-ignore lint/suspicious/noConsole: the measured times are the point of this test
  console.info(`${what}: ${took} ms`)
  expect(took, `${what} took ${took} ms`).toBeLessThan(limitMs)
}

describe(`with ${LINES.toLocaleString('en')} sale lines`, () => {
  it('opens the dashboard at once', async () => {
    await timed('home', () => company.owner.call(insightsApi.home, { query: {} }), 1_500)
    await timed('forecast', () => company.owner.call(insightsApi.forecast, { query: {} }), 2_000)
  })

  it.each(REPORT_KINDS.filter((k) => !['voids', 'discounts', 'refunds'].includes(k)))(
    'answers a month of %s quickly, compared with the year before',
    async (report) => {
      await timed(
        `${report}, one month`,
        () =>
          company.owner.call(insightsApi.report, {
            params: { report },
            query: { from: '2026-12-01', to: '2026-12-31', compare: 'year' },
          }),
        2_000,
      )
    },
  )

  it.each(['days', 'items', 'profit_dishes', 'methods', 'discounts'] as const)(
    'answers two whole years of %s',
    async (report) => {
      await timed(
        `${report}, two years`,
        () =>
          company.owner.call(insightsApi.report, { params: { report }, query: { from: FIRST, to: LAST } }),
        report === 'discounts' ? 20_000 : 10_000,
      )
    },
  )
})
