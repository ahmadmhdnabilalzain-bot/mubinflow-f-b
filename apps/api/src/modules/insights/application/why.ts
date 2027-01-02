import type { WhyAnswer, WhyBill, WhyQuery } from '@mubinflow/contracts'
import { whyColumns } from '@mubinflow/contracts'
import { daysBetween } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { forbidden, invalid, notFound } from '../../../platform/errors.ts'
import { itemIndex } from '../../catalog/index.ts'
import { listBrands } from '../../identity/index.ts'
import { branchesFor } from './access.ts'
import { GROUP_TYPES, type Scope, within } from './totals.ts'

/**
 * The bills behind a figure. Each source below picks its rows with the same conditions as the report that shows the
 * figure (`reports.ts`), so what is listed adds up to it, to the fils.
 */

/** As many bills as a person can look through. The rest is added up, so that the sum stays whole. */
const LISTED = 500

type Sql = ReturnType<typeof sql>

interface Asked {
  scope: Scope
  query: WhyQuery
}

/** One part of the figure: what one bill (or refund) brought to it. */
interface Part {
  saleId: string
  value: number
}

const parts = async (ctx: Ctx, statement: ReturnType<typeof sql<{ saleId: string; value: string }>>) =>
  (await statement.execute(ctx.tx)).rows.map((r) => ({ saleId: r.saleId, value: Number(r.value) }))

/** How each grouping names its rows, as the reports do. */
function saleKey(query: WhyQuery): Sql {
  const by = query.report === 'custom' ? (query.by ?? 'day') : query.report
  switch (by) {
    case 'day':
    case 'days':
      return sql`s.business_day`
    case 'hour':
    case 'hours':
      return sql`lpad(s.hour::text, 2, '0')`
    case 'weekday':
    case 'weekdays':
      return sql`extract(isodow from s.business_day)`
    case 'channel':
    case 'channels':
      return sql`s.channel`
    case 'table':
    case 'tables':
      return sql`coalesce(s.table_name, '')`
    case 'branch':
    case 'branches':
      return sql`s.branch_id`
    default:
      return sql`coalesce(s.staff_id::text, '')`
  }
}

const SALE_VALUES: Record<string, Sql> = {
  net: sql`s.net_fils`,
  service: sql`s.service_charge_fils`,
  fee: sql`s.municipality_fee_fils`,
  vat: sql`s.vat_fils`,
  rounding: sql`s.rounding_fils`,
  total: sql`s.total_fils`,
  discount: sql`s.discount_fils`,
  bills: sql`(s.doc = 'invoice' and s.replaces_invoice_id is null)::int`,
  // A split table pays in several bills that each name all its guests: count them on the first.
  covers: sql`case when s.doc = 'invoice' and s.replaces_invoice_id is null
    and s.id = first_value(s.id) over (partition by coalesce(s.order_id, s.id) order by s.replaces_invoice_id nulls first, s.issued_at, s.id)
    then coalesce(s.covers, 0) else 0 end`,
}

function fromSales(ctx: Ctx, { scope, query }: Asked) {
  // Only the custom report counts one channel alone.
  const channel = query.channel ? sql`and s.channel = ${query.channel}` : sql``
  return parts(
    ctx,
    sql<{ saleId: string; value: string }>`
      select g.id as "saleId", sum(g.value) as value from (
        select s.id, (${saleKey(query)})::text as key, ${SALE_VALUES[query.column] as Sql} as value
        from insights.sale s where ${within(scope, 's')} ${channel}) g
      where ${query.key === undefined ? sql`true` : sql`g.key = ${query.key}`}
      group by g.id`,
  )
}

const LINE_VALUES: Record<string, Sql> = {
  qty: sql`l.qty`,
  net: sql`l.net_fils`,
  discount: sql`l.discount_fils`,
  cost: sql`l.cost_fils`,
  profit_after_cost: sql`l.net_fils - l.cost_fils`,
}

async function fromLines(ctx: Ctx, { scope, query }: Asked): Promise<Part[]> {
  const { group, hour, channel } = query
  const types: string[] | null = group ? [...GROUP_TYPES[group]] : null
  const byChannel = query.report === 'profit_channels'
  const { rows } = await sql<{
    saleId: string
    menuItemId: string | null
    name: string
    channel: string
    value: string
  }>`
    select l.sale_id as "saleId", l.menu_item_id as "menuItemId", l.name, l.channel,
      sum(${LINE_VALUES[query.column] as Sql}) as value
    from insights.sale_line l
    ${hour === undefined ? sql`` : sql`join insights.sale s on s.id = l.sale_id and s.hour = ${hour}`}
    where ${within(scope, 'l')} ${types ? sql`and l.type = any(${types})` : sql``}
      ${channel ? sql`and l.channel = ${channel}` : sql``}
    group by 1, 2, 3, 4`.execute(ctx.tx)

  const grouped = query.report === 'custom' ? query.by : query.report
  const items =
    grouped === 'sections' || grouped === 'section' || grouped === 'brands' ? await itemIndex(ctx) : []
  const groupOf = new Map(
    items.map((i) => [i.id, grouped === 'brands' ? i.brandId : (i.sectionNames[0] ?? null)]),
  )
  const brands = grouped === 'brands' ? new Set(await knownBrands(ctx)) : null
  const keyOf = (r: (typeof rows)[number]): string => {
    if (byChannel) return r.channel
    if (grouped === 'sections' || grouped === 'section' || grouped === 'brands') {
      const found = (r.menuItemId && groupOf.get(r.menuItemId)) || ''
      return brands && !brands.has(found) ? '' : found
    }
    return r.menuItemId ?? `name:${r.name}`
  }
  const wanted = rows.filter((r) => query.key === undefined || keyOf(r) === query.key)
  const bySale = new Map<string, number>()
  for (const r of wanted) bySale.set(r.saleId, (bySale.get(r.saleId) ?? 0) + Number(r.value))
  return [...bySale].map(([saleId, value]) => ({ saleId, value }))
}

const knownBrands = async (ctx: Ctx) => (await listBrands(ctx)).map((b) => b.id)

function fromTenders(ctx: Ctx, { scope, query }: Asked) {
  const value =
    query.column === 'amount'
      ? sql`t.amount_fils`
      : query.column === 'tips'
        ? sql`t.tip_fils`
        : sql`(t.source_type = 'sale')::int`
  return parts(
    ctx,
    sql<{ saleId: string; value: string }>`
      select t.source_id as "saleId", sum(${value}) as value from insights.tender t
      where ${within(scope, 't')} ${query.key === undefined ? sql`` : sql`and t.method = ${query.key}`}
      group by 1`,
  )
}

/** The VAT report: lines by kind of supply, the charges of each bill, and the VAT that belongs to the charges. */
function fromTax(ctx: Ctx, { scope, query }: Asked) {
  const net = query.column === 'net'
  const key = query.key
  const category = key?.startsWith('category:') ? key.slice('category:'.length) : null
  if (category !== null) {
    return parts(
      ctx,
      sql<{ saleId: string; value: string }>`
        select l.sale_id as "saleId", sum(${net ? sql`l.net_fils` : sql`l.vat_fils`}) as value
        from insights.sale_line l where ${within(scope, 'l')} and l.vat_category = ${category} group by 1`,
    )
  }
  const lines = (column: Sql) =>
    sql`coalesce((select sum(${column}) from insights.sale_line l where l.sale_id = s.id), 0)`
  const charge: Record<string, Sql> = {
    service: sql`s.service_charge_fils`,
    fee: sql`s.municipality_fee_fils`,
    rounding: sql`s.rounding_fils`,
  }
  const value =
    key === undefined
      ? net
        ? sql`${lines(sql`l.net_fils`)} + s.service_charge_fils + s.municipality_fee_fils + s.rounding_fils`
        : sql`s.vat_fils`
      : key === 'vat_on_charges'
        ? net
          ? sql`0`
          : sql`s.vat_fils - ${lines(sql`l.vat_fils`)}`
        : net
          ? (charge[key] ?? sql`0`)
          : sql`0`
  return parts(
    ctx,
    sql<{ saleId: string; value: string }>`
      select s.id as "saleId", ${value} as value from insights.sale s where ${within(scope, 's')}`,
  )
}

const DISH_REPORTS = ['items', 'sections', 'brands', 'profit_dishes', 'profit_channels']

function sourceOf(query: WhyQuery) {
  if (query.report === 'methods') return fromTenders
  if (query.report === 'tax') return fromTax
  const dishes =
    DISH_REPORTS.includes(query.report) ||
    (query.report === 'custom' && (query.by === 'dish' || query.by === 'section'))
  return dishes ? fromLines : fromSales
}

const COST_COLUMNS = ['cost', 'profit_after_cost']
const MOST_DAYS = 1_100

const kindOf = (column: string): WhyAnswer['kind'] =>
  column === 'qty' ? 'qty' : ['bills', 'covers', 'payments'].includes(column) ? 'count' : 'money'

export async function why(ctx: Ctx, query: WhyQuery): Promise<WhyAnswer> {
  if (query.to < query.from) throw invalid('bad_period', 'The period ends before it starts')
  if (daysBetween(query.from, query.to) >= MOST_DAYS) {
    throw invalid('report_too_long', 'Ask for at most three years at a time')
  }
  if (!whyColumns(query.report, query.by).includes(query.column)) throw notFound('This figure')
  const allowed = await branchesFor(ctx, 'insights.view', query.branchId)
  const costs =
    query.report === 'profit_dishes' ||
    query.report === 'profit_channels' ||
    COST_COLUMNS.includes(query.column)
  if (costs && !allowed.every((b) => ctx.inBranch(b.id).can('stock.view_cost'))) {
    throw forbidden('stock.view_cost')
  }
  const scope = { from: query.from, to: query.to, branchIds: allowed.map((b) => b.id) }
  const found = (await sourceOf(query)(ctx, { scope, query })).filter((p) => p.value !== 0)

  const ids = found.map((p) => p.saleId)
  const { rows: bills } = await sql<{
    id: string
    number: string
    doc: string
    at: string
    channel: string
    table: string | null
  }>`
    select s.id, s.number, s.doc, s.issued_at as at, s.channel, s.table_name as "table"
    from insights.sale s where s.id = any(${ids}::uuid[])`.execute(ctx.tx)
  const known = new Map(bills.map((b) => [b.id, b]))
  // Money given back is a tender of a refund, which is no bill here: it is dated by when it went out.
  const others = await refundTimes(
    ctx,
    ids.filter((id) => !known.has(id)),
  )
  const rows = found
    .map((p) => {
      const bill = known.get(p.saleId)
      return {
        saleId: bill ? bill.id : null,
        number: bill?.number ?? null,
        creditNote: bill?.doc === 'credit_note',
        at: new Date(bill?.at ?? others.get(p.saleId) ?? ctx.now).toISOString(),
        channel: bill?.channel ?? null,
        table: bill?.table ?? null,
        value: p.value,
      }
    })
    .sort((a, b) => b.at.localeCompare(a.at) || (a.number ?? '').localeCompare(b.number ?? ''))
  const sum = (list: typeof rows) => list.reduce((n, r) => n + r.value, 0)
  const rest = rows.slice(LISTED)
  return {
    kind: kindOf(query.column),
    value: sum(rows),
    bills: rows.length,
    rows: rows.slice(0, LISTED),
    restCount: rest.length,
    restValue: sum(rest),
  }
}

async function refundTimes(ctx: Ctx, ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map()
  const { rows } = await sql<{ id: string; day: string }>`
    select t.source_id as id, min(t.business_day)::text as day from insights.tender t
    where t.source_id = any(${ids}::uuid[]) group by 1`.execute(ctx.tx)
  return new Map(rows.map((r) => [r.id, `${r.day}T00:00:00Z`]))
}

export async function whyBill(ctx: Ctx, id: string): Promise<WhyBill> {
  const bill = await ctx.tx.selectFrom('insights.sale').selectAll().where('id', '=', id).executeTakeFirst()
  if (!bill || !ctx.inBranch(bill.branchId).can('insights.view')) throw notFound('This bill')
  const lines = await ctx.tx
    .selectFrom('insights.saleLine')
    .select(['name', 'nameAr', 'qty', 'netFils'])
    .where('saleId', '=', id)
    .orderBy('position')
    .execute()
  return {
    number: bill.number,
    creditNote: bill.doc === 'credit_note',
    at: new Date(bill.issuedAt).toISOString(),
    lines: lines.map((l) => ({ ...l, qty: Number(l.qty), netFils: Number(l.netFils) })),
    netFils: Number(bill.netFils),
    serviceChargeFils: Number(bill.serviceChargeFils),
    municipalityFeeFils: Number(bill.municipalityFeeFils),
    vatFils: Number(bill.vatFils),
    totalFils: Number(bill.totalFils),
  }
}
