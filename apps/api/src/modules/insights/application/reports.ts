import type {
  CustomGroup,
  InsightColumn,
  InsightQuery,
  InsightReport,
  ReportKind,
} from '@mubinflow/contracts'
import { addDays, daysBetween } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { forbidden, invalid } from '../../../platform/errors.ts'
import { runsCompanyWork } from '../../../platform/responsibility.ts'
import { itemIndex } from '../../catalog/index.ts'
import { listBrands, listNames } from '../../identity/index.ts'
import { profitNowFigures } from '../../ledger/index.ts'
import { holidaysOf } from '../../people/index.ts'
import { shareOverhead } from '../domain/net-profit.ts'
import { previousRange } from '../domain/periods.ts'
import { basisPoints, besides, columns, type Draft, ratio, sumColumns } from '../domain/reports.ts'
import { branchesFor } from './access.ts'
import { readFees } from './fees.ts'
import { GROUP_TYPES, isRefund, type Scope, within } from './totals.ts'

interface Built {
  columns: InsightColumn[]
  rows: Draft[]
  totals: (number | string | null)[]
  incomplete?: boolean
}

interface Options {
  scope: Scope
  group: InsightQuery['group']
  hour: InsightQuery['hour']
  /** Whether costs and profit may be shown. */
  seeCost: boolean
  by?: InsightQuery['by']
  show?: InsightQuery['show']
  channel?: InsightQuery['channel']
}

type Builder = (ctx: Ctx, options: Options) => Promise<Built>

const query = async <T>(ctx: Ctx, statement: ReturnType<typeof sql<T>>): Promise<T[]> =>
  (await statement.execute(ctx.tx)).rows

const namesOfPeople = async (ctx: Ctx) => new Map((await listNames(ctx)).map((p) => [p.id, p]))

/** Bills, covers and money of the sales grouped by an expression over insights.sale. */
function salesBy(ctx: Ctx, scope: Scope, key: ReturnType<typeof sql>, channel?: string) {
  return query(
    ctx,
    sql<{
      key: string | null
      bills: string
      covers: string
      net: string
      service: string
      fee: string
      vat: string
      rounding: string
      total: string
      discount: string
    }>`
    select g.key, count(*) filter (where g.is_bill) as bills, coalesce(sum(g.covers), 0) as covers,
      sum(g.net) as net, sum(g.service) as service, sum(g.fee) as fee, sum(g.vat) as vat, sum(g.rounding) as rounding,
      sum(g.total) as total,
      sum(g.discount) as discount
    from (
      select ${key}::text as key, s.doc = 'invoice' and s.replaces_invoice_id is null as is_bill,
        -- A split table pays in several bills that each name all its guests: count them once.
        case when s.doc = 'invoice' and s.replaces_invoice_id is null
          and s.id = first_value(s.id) over (partition by coalesce(s.order_id, s.id) order by s.replaces_invoice_id nulls first, s.issued_at, s.id)
          then s.covers end as covers,
        s.net_fils as net, s.service_charge_fils as service, s.municipality_fee_fils as fee, s.vat_fils as vat,
        s.rounding_fils as rounding, s.total_fils as total, s.discount_fils as discount
      from insights.sale s where ${within(scope, 's')} ${channel ? sql`and s.channel = ${channel}` : sql``}
    ) g group by g.key order by g.key`,
  )
}

const MONEY_COLUMNS = columns([
  ['bills', 'count'],
  ['covers', 'count'],
  ['net', 'money'],
  ['service', 'money'],
  ['fee', 'money'],
  ['vat', 'money'],
  // Cash is rounded to what can be paid in coins: the difference stands here, so that every row adds up.
  ['rounding', 'money'],
  ['total', 'money'],
  ['average', 'money'],
])

const moneyValues = (r: Awaited<ReturnType<typeof salesBy>>[number]) => [
  Number(r.bills),
  Number(r.covers),
  Number(r.net),
  Number(r.service),
  Number(r.fee),
  Number(r.vat),
  Number(r.rounding),
  Number(r.total),
  ratio(Number(r.net), Number(r.bills)),
]

/** The totals of a report whose last column is the average bill. */
function moneyTotals(rows: Draft[]) {
  const totals = sumColumns(MONEY_COLUMNS, rows)
  totals[8] = ratio(totals[2] as number, totals[0] as number)
  return totals
}

const simple =
  (key: ReturnType<typeof sql>, name: (k: string) => Omit<Draft, 'key' | 'values'>): Builder =>
  async (ctx, { scope, channel }) => {
    const rows = (await salesBy(ctx, scope, key, channel)).map((r) => ({
      key: r.key ?? '',
      ...name(r.key ?? ''),
      values: moneyValues(r),
    }))
    return { columns: MONEY_COLUMNS, rows, totals: moneyTotals(rows) }
  }

const days: Builder = simple(sql`s.business_day`, (k) => ({ name: k }))
const hours: Builder = simple(sql`lpad(s.hour::text, 2, '0')`, (k) => ({ name: `${k}:00` }))
const weekdays: Builder = simple(sql`extract(isodow from s.business_day)`, (k) => ({ code: k }))
const channels: Builder = simple(sql`s.channel`, (k) => ({ code: k }))
const tables: Builder = simple(sql`coalesce(s.table_name, '')`, (k) =>
  k ? { name: k } : { code: 'no_table' },
)

const staff: Builder = async (ctx, { scope }) => {
  const names = await namesOfPeople(ctx)
  const rows = (await salesBy(ctx, scope, sql`s.staff_id`)).map((r) => {
    const person = r.key ? names.get(r.key) : undefined
    return {
      key: r.key ?? '',
      ...(person ? { name: person.name, nameAr: person.nameAr } : { code: 'no_one' }),
      values: [
        Number(r.bills),
        Number(r.net),
        Number(r.discount),
        Number(r.total),
        ratio(Number(r.net), Number(r.bills)),
      ],
    }
  })
  const list = columns([
    ['bills', 'count'],
    ['net', 'money'],
    ['discount', 'money'],
    ['total', 'money'],
    ['average', 'money'],
  ])
  const totals = sumColumns(list, rows)
  totals[4] = ratio(totals[1] as number, totals[0] as number)
  return {
    columns: list,
    rows: rows.sort((a, b) => (b.values[1] as number) - (a.values[1] as number)),
    totals,
  }
}

/** What was sold of each dish, per channel when asked. */
async function itemSums(ctx: Ctx, { scope, group, hour, channel }: Options, byChannel = false) {
  const types: string[] | null = group ? [...GROUP_TYPES[group]] : null
  const rows = await query(
    ctx,
    sql<{
      menuItemId: string | null
      name: string
      nameAr: string | null
      channel: string | null
      qty: string
      net: string
      gross: string
      discount: string
      cost: string
      incomplete: boolean
    }>`
    select l.menu_item_id as "menuItemId", max(l.name) as name, max(l.name_ar) as "nameAr",
      ${byChannel ? sql`l.channel` : sql`null::text`} as channel,
      sum(l.qty) as qty, sum(l.net_fils) as net, sum(l.net_fils + l.vat_fils) as gross,
      sum(l.discount_fils) as discount, sum(l.cost_fils) as cost,
      bool_or(l.incomplete or (not l.costed and l.qty > 0 and l.type in ('food', 'drink', 'alcohol'))) as incomplete
    from insights.sale_line l
    ${hour === undefined ? sql`` : sql`join insights.sale s on s.id = l.sale_id and s.hour = ${hour}`}
    where ${within(scope, 'l')} ${types ? sql`and l.type = any(${types})` : sql``}
      ${channel ? sql`and l.channel = ${channel}` : sql``}
    group by l.menu_item_id, case when l.menu_item_id is null then l.name end${byChannel ? sql`, l.channel` : sql``}`,
  )
  return rows.map((r) => ({
    key: r.menuItemId ?? `name:${r.name}`,
    menuItemId: r.menuItemId,
    name: r.name,
    nameAr: r.nameAr,
    channel: r.channel,
    qty: Number(r.qty),
    net: Number(r.net),
    gross: Number(r.gross),
    discount: Number(r.discount),
    cost: Number(r.cost),
    incomplete: r.incomplete,
  }))
}

const byNet = (a: Draft, b: Draft) =>
  ((b.values[b.values.length - 1] as number) ?? 0) - ((a.values[a.values.length - 1] as number) ?? 0)

const items: Builder = async (ctx, options) => {
  const sums = await itemSums(ctx, options)
  // What each dish earns over its ingredients, for those who may see costs.
  const list = columns([
    ['qty', 'qty'],
    ['discount', 'money'],
    ...(options.seeCost ? ([['profit_after_cost', 'money']] as const) : []),
    ['net', 'money'],
  ])
  const rows = sums.map((s) => ({
    key: s.key,
    name: s.name,
    nameAr: s.nameAr,
    values: [s.qty, s.discount, ...(options.seeCost ? [s.net - s.cost] : []), s.net],
  }))
  return {
    columns: list,
    rows: rows.sort(byNet),
    totals: sumColumns(list, rows),
    incomplete: options.seeCost && sums.some((s) => s.incomplete),
  }
}

const sections: Builder = async (ctx, options) => {
  const sectionOf = new Map((await itemIndex(ctx)).map((i) => [i.id, i.sectionNames[0] ?? null]))
  const groups = new Map<string, Draft>()
  for (const s of await itemSums(ctx, options)) {
    const section = (s.menuItemId && sectionOf.get(s.menuItemId)) || null
    const row = groups.get(section ?? '') ?? {
      key: section ?? '',
      ...(section ? { name: section } : { code: 'no_section' }),
      values: [0, 0, 0],
    }
    row.values = [
      (row.values[0] as number) + s.qty,
      (row.values[1] as number) + s.discount,
      (row.values[2] as number) + s.net,
    ]
    groups.set(section ?? '', row)
  }
  const list = columns([
    ['qty', 'qty'],
    ['discount', 'money'],
    ['net', 'money'],
  ])
  const rows = [...groups.values()].sort(byNet)
  return { columns: list, rows, totals: sumColumns(list, rows) }
}

/** What each brand sold, for a company that runs several from one kitchen. */
const brands: Builder = async (ctx, options) => {
  const brandOf = new Map((await itemIndex(ctx)).map((i) => [i.id, i.brandId]))
  const named = new Map((await listBrands(ctx)).map((b) => [b.id, b]))
  const groups = new Map<string, Draft>()
  for (const s of await itemSums(ctx, options)) {
    const brand = named.get((s.menuItemId && brandOf.get(s.menuItemId)) || '')
    const row = groups.get(brand?.id ?? '') ?? {
      key: brand?.id ?? '',
      ...(brand ? { name: brand.name, nameAr: brand.nameAr } : { code: 'no_section' }),
      values: [0, 0, 0],
    }
    row.values = [
      (row.values[0] as number) + s.qty,
      (row.values[1] as number) + s.discount,
      (row.values[2] as number) + s.net,
    ]
    groups.set(brand?.id ?? '', row)
  }
  const list = columns([
    ['qty', 'qty'],
    ['discount', 'money'],
    ['net', 'money'],
  ])
  const rows = [...groups.values()].sort(byNet)
  return { columns: list, rows, totals: sumColumns(list, rows) }
}

const methods: Builder = async (ctx, { scope }) => {
  const found = await query(
    ctx,
    sql<{ method: string; count: string; amount: string; tips: string }>`
    select t.method, count(*) filter (where t.source_type = 'sale') as count, sum(t.amount_fils) as amount,
      sum(t.tip_fils) as tips
    from insights.tender t where ${within(scope, 't')} group by t.method order by sum(t.amount_fils) desc`,
  )
  const list = columns([
    ['payments', 'count'],
    ['amount', 'money'],
    ['tips', 'money'],
  ])
  const rows = found.map((r) => ({
    key: r.method,
    code: r.method,
    values: [Number(r.count), Number(r.amount), Number(r.tips)],
  }))
  return { columns: list, rows, totals: sumColumns(list, rows) }
}

/**
 * The VAT of the period by kind of supply, with the service charge and municipality fee beside it. The total ties to the
 * output tax of the VAT return.
 */
const tax: Builder = async (ctx, { scope }) => {
  const [money] = await query(
    ctx,
    sql<{ net: string; service: string; fee: string; vat: string; rounding: string; total: string }>`
    select coalesce(sum(net_fils), 0) as net, coalesce(sum(service_charge_fils), 0) as service,
      coalesce(sum(municipality_fee_fils), 0) as fee, coalesce(sum(vat_fils), 0) as vat,
      coalesce(sum(rounding_fils), 0) as rounding, coalesce(sum(total_fils), 0) as total
    from insights.sale s where ${within(scope, 's')}`,
  )
  const m = money as Record<string, string>
  const byCategory = await query(
    ctx,
    sql<{ category: string; net: string; vat: string }>`
    select l.vat_category as category, sum(l.net_fils) as net, sum(l.vat_fils) as vat
    from insights.sale_line l where ${within(scope, 'l')} group by 1 order by 1`,
  )
  const rows: Draft[] = [
    ...byCategory.map((c) => ({
      key: `category:${c.category}`,
      code: `vat_${c.category}`,
      values: [Number(c.net), Number(c.vat)],
    })),
    { key: 'service', code: 'service_charge', values: [Number(m.service), 0] },
    { key: 'fee', code: 'municipality_fee', values: [Number(m.fee), 0] },
    { key: 'rounding', code: 'rounding', values: [Number(m.rounding), 0] },
  ]
  // VAT on the service charge is part of the document's VAT but of no line: it is shown on its own.
  const onCharges = Number(m.vat) - byCategory.reduce((s, c) => s + Number(c.vat), 0)
  rows.push({ key: 'vat_on_charges', code: 'vat_on_charges', values: [0, onCharges] })
  const list = columns([
    ['net', 'money'],
    ['vat', 'money'],
  ])
  return {
    columns: list,
    rows: rows.filter((r) => r.values.some((v) => v !== 0)),
    totals: sumColumns(list, rows),
  }
}

const voids: Builder = async (ctx, { scope }) => {
  const found = await query(
    ctx,
    sql<{
      id: string
      at: string
      name: string | null
      nameAr: string | null
      qty: string
      value: string
      made: boolean
      afterBill: boolean
      reason: string
      byName: string | null
    }>`
    select v.id, v.at, v.name, v.name_ar as "nameAr", v.qty, v.value_fils as value, v.made, v.after_bill as "afterBill",
      v.reason, v.by_name as "byName"
    from insights.void v where ${within(scope, 'v')} order by v.at desc`,
  )
  const list = columns([
    ['at', 'time'],
    ['qty', 'qty'],
    ['value', 'money'],
    ['reason', 'text'],
    ['by', 'text'],
    ['made', 'text'],
    ['after_bill', 'text'],
  ])
  const rows = found.map((r) => ({
    key: r.id,
    name: r.name,
    nameAr: r.nameAr,
    values: [
      new Date(r.at).toISOString(),
      Number(r.qty),
      Number(r.value),
      r.reason,
      r.byName,
      r.made ? 'yes' : 'no',
      r.afterBill ? 'yes' : 'no',
    ],
  }))
  const totals = sumColumns(list, rows)
  totals[1] = null
  return { columns: list, rows, totals }
}

/**
 * Who gave money away is whoever gave the discount or wrote the bill off, not whoever served the table. A
 * reduction with no such record, such as a free coffee from a stamp card, names nobody.
 */
const discounts: Builder = async (ctx, { scope }) => {
  const found = await query(
    ctx,
    sql<{
      id: string
      at: string
      number: string
      givenBy: string | null
      amount: string
      reason: string | null
      approvedBy: string | null
    }>`
    select s.id, s.issued_at as at, s.number, d.given as "givenBy", s.discount_fils as amount, d.reason,
      d.approved as "approvedBy"
    from insights.sale s
    left join lateral (
      select string_agg(distinct d.by_name, ', ') as given, string_agg(distinct d.reason, ', ') as reason,
        string_agg(distinct d.approved_by_name, ', ') as approved
      from insights.discount d where d.order_id = s.order_id and not d.removed) d on true
    where ${within(scope, 's')} and s.discount_fils <> 0 order by s.issued_at desc`,
  )
  const list = columns([
    ['at', 'time'],
    ['given_by', 'text'],
    ['discount', 'money'],
    ['reason', 'text'],
    ['approved_by', 'text'],
  ])
  const rows = found.map((r) => ({
    key: r.id,
    name: r.number,
    values: [new Date(r.at).toISOString(), r.givenBy, Number(r.amount), r.reason, r.approvedBy],
  }))
  return { columns: list, rows, totals: sumColumns(list, rows) }
}

const refunds: Builder = async (ctx, { scope }) => {
  const found = await query(
    ctx,
    sql<{
      id: string
      at: string
      number: string
      total: string
      reason: string | null
      byName: string | null
    }>`
    select s.id, s.issued_at as at, s.number, -s.total_fils as total, s.reason, s.by_name as "byName"
    from insights.sale s where ${within(scope, 's')} and ${isRefund('s')} order by s.issued_at desc`,
  )
  const list = columns([
    ['at', 'time'],
    ['total', 'money'],
    ['reason', 'text'],
    ['by', 'text'],
  ])
  const rows = found.map((r) => ({
    key: r.id,
    name: r.number,
    values: [new Date(r.at).toISOString(), Number(r.total), r.reason, r.byName],
  }))
  return { columns: list, rows, totals: sumColumns(list, rows) }
}

const PROFIT_COLUMNS = columns([
  ['qty', 'qty'],
  ['net', 'money'],
  ['cost', 'money'],
  ['commission', 'money'],
  ['card_fees', 'money'],
  ['profit', 'money'],
  ['margin', 'percent'],
])

/** What was paid by card or online in the period, as the base of the payment companies' share. */
async function cardShare(ctx: Ctx, scope: Scope): Promise<number> {
  const [row] = await query(
    ctx,
    sql<{ card: string; all: string }>`
    select coalesce(sum(amount_fils) filter (where method in ('card', 'online')), 0) as card,
      coalesce(sum(amount_fils), 0) as "all"
    from insights.tender t where ${within(scope, 't')}`,
  )
  const all = Number(row?.all ?? 0)
  return all > 0 ? Number(row?.card ?? 0) / all : 0
}

/**
 * Selling price without VAT and charges, minus ingredients (packaging is one of them), delivery-app commission and what
 * card payments cost. Card fees are spread over all sales by the share that was paid by card.
 */
function profitRow(
  fees: { aggregatorBp: number; cardBp: number },
  share: number,
  sum: { qty: number; net: number; gross: number; cost: number; channel: string | null },
) {
  const commission = sum.channel === 'aggregator' ? Math.round((sum.gross * fees.aggregatorBp) / 10_000) : 0
  // Delivery apps take the money themselves: their orders carry no card fee.
  const cardFee = sum.channel === 'aggregator' ? 0 : Math.round((sum.gross * share * fees.cardBp) / 10_000)
  return [sum.qty, sum.net, sum.cost, commission, cardFee, sum.net - sum.cost - commission - cardFee, null]
}

function profit(rows: Draft[]) {
  for (const row of rows) row.values[6] = basisPoints(row.values[5] as number, row.values[1] as number)
  const totals = sumColumns(PROFIT_COLUMNS, rows)
  totals[6] = basisPoints(totals[5] as number, totals[1] as number)
  return {
    columns: PROFIT_COLUMNS,
    rows: rows.sort((a, b) => (b.values[5] as number) - (a.values[5] as number)),
    totals,
  }
}

const addInto = (
  into: Map<string, Draft>,
  key: string,
  about: Omit<Draft, 'key' | 'values'>,
  values: Draft['values'],
) => {
  const row = into.get(key)
  if (!row) into.set(key, { key, ...about, values: [...values] })
  else row.values = row.values.map((v, i) => (v === null ? null : (v as number) + (values[i] as number)))
}

const profitDishes: Builder = async (ctx, options) => {
  const fees = await readFees(ctx)
  const share = await cardShare(ctx, options.scope)
  const sums = await itemSums(ctx, options, true)
  const dishes = new Map<string, Draft>()
  for (const s of sums) addInto(dishes, s.key, { name: s.name, nameAr: s.nameAr }, profitRow(fees, share, s))
  const built = { ...profit([...dishes.values()]), incomplete: sums.some((s) => s.incomplete) }
  return withNetProfit(ctx, options, built)
}

/**
 * Adds each dish's share of wages, rent and everything else in the books. Only for whoever may read the books, and only
 * where all dishes are listed: a share of a part of the menu would not mean anything.
 */
async function withNetProfit(ctx: Ctx, { scope, group, hour }: Options, built: Built): Promise<Built> {
  const seesBooks = scope.branchIds.every((id) => ctx.inBranch(id).can('ledger.view'))
  if (group || hour !== undefined || !seesBooks || !(await runsCompanyWork(ctx))) return built
  let profitFils = 0
  for (const branchId of scope.branchIds) {
    profitFils += (await profitNowFigures(ctx, { from: scope.from, to: scope.to, branchId })).leftFils
  }
  const shares = shareOverhead(
    built.rows.map((r) => ({ netFils: r.values[1] as number, costFils: r.values[2] as number })),
    profitFils,
  )
  const rows = built.rows.map((row, i) => {
    const overhead = shares[i] as number
    return {
      ...row,
      values: [...row.values, overhead, (row.values[1] as number) - (row.values[2] as number) - overhead],
    }
  })
  const list = [
    ...built.columns,
    ...columns([
      ['overhead', 'money'],
      ['net_profit', 'money'],
    ]),
  ]
  const totals = sumColumns(list, rows)
  totals[6] = built.totals[6] ?? null
  return { ...built, columns: list, rows, totals }
}

/** Ingredients and wages are the two costs a venue can steer day by day. Read from the books, one row a day. */
const prime: Builder = async (ctx, { scope }) => {
  for (const id of scope.branchIds) if (!ctx.inBranch(id).can('ledger.view')) throw forbidden('ledger.view')
  const list = columns([
    ['net', 'money'],
    ['food', 'money'],
    ['staff_cost', 'money'],
    ['prime', 'money'],
    ['prime_percent', 'percent'],
  ])
  const rows: Draft[] = []
  for (let day = scope.from; day <= scope.to; day = addDays(day, 1)) {
    let sales = 0
    let food = 0
    let staffCost = 0
    for (const branchId of scope.branchIds) {
      const figures = await profitNowFigures(ctx, { from: day, to: day, branchId })
      sales += figures.salesFils
      food += figures.foodFils
      staffCost += figures.staffFils ?? 0
    }
    if (sales === 0 && food === 0) continue
    rows.push({
      key: day,
      name: day,
      values: [sales, food, staffCost, food + staffCost, basisPoints(food + staffCost, sales)],
    })
  }
  const totals = sumColumns(list, rows)
  totals[4] = basisPoints(totals[3] as number, totals[0] as number)
  return { columns: list, rows, totals }
}

const profitChannels: Builder = async (ctx, options) => {
  const fees = await readFees(ctx)
  const share = await cardShare(ctx, options.scope)
  const sums = await itemSums(ctx, options, true)
  const found = new Map<string, Draft>()
  for (const s of sums) addInto(found, s.channel ?? '', { code: s.channel }, profitRow(fees, share, s))
  return { ...profit([...found.values()]), incomplete: sums.some((s) => s.incomplete) }
}

const branches: Builder = async (ctx, { scope, seeCost }) => {
  const names = new Map((await branchesFor(ctx, 'insights.view')).map((b) => [b.id, b]))
  const seesBooks = scope.branchIds.every((id) => ctx.inBranch(id).can('ledger.view'))
  const withProfit = seeCost && seesBooks && (await runsCompanyWork(ctx))
  const sales = await salesBy(ctx, scope, sql`s.branch_id`)
  const cost = new Map(
    (
      await query(
        ctx,
        sql<{ branchId: string; cost: string }>`
        select c.branch_id as "branchId", sum(c.cost_fils) as cost from insights.cost c
        where ${within(scope, 'c')} group by 1`,
      )
    ).map((r) => [r.branchId, Number(r.cost)]),
  )
  const voided = new Map(
    (
      await query(
        ctx,
        sql<{ branchId: string; value: string }>`
        select v.branch_id as "branchId", sum(v.value_fils) as value from insights.void v
        where ${within(scope, 'v')} group by 1`,
      )
    ).map((r) => [r.branchId, Number(r.value)]),
  )
  const list = columns([
    ['bills', 'count'],
    ['covers', 'count'],
    ['net', 'money'],
    ['average', 'money'],
    ['discount', 'money'],
    ['voids', 'money'],
    ...(seeCost ? ([['food_cost', 'percent']] as const) : []),
    ...(withProfit ? ([['net_profit', 'money']] as const) : []),
  ])
  const rows: Draft[] = []
  for (const branchId of scope.branchIds) {
    const branch = names.get(branchId)
    const s = sales.find((r) => r.key === branchId)
    const net = Number(s?.net ?? 0)
    const values: Draft['values'] = [
      Number(s?.bills ?? 0),
      Number(s?.covers ?? 0),
      net,
      ratio(net, Number(s?.bills ?? 0)),
      Number(s?.discount ?? 0),
      voided.get(branchId) ?? 0,
    ]
    if (seeCost) values.push(basisPoints(cost.get(branchId) ?? 0, net))
    if (withProfit) {
      values.push((await profitNowFigures(ctx, { from: scope.from, to: scope.to, branchId })).leftFils)
    }
    rows.push({ key: branchId, name: branch?.name ?? '', nameAr: branch?.nameAr ?? null, values })
  }
  const totals = sumColumns(list, rows)
  totals[3] = ratio(totals[2] as number, totals[0] as number)
  if (seeCost)
    totals[6] = basisPoints(
      [...cost.values()].reduce((a, b) => a + b, 0),
      totals[2] as number,
    )
  return {
    columns: list,
    rows: rows.sort((a, b) => (b.values[2] as number) - (a.values[2] as number)),
    totals,
  }
}

const byBranch: Builder = async (ctx, options) => {
  const names = new Map((await branchesFor(ctx, 'insights.view')).map((b) => [b.id, b]))
  const built = await simple(sql`s.branch_id`, (k) => ({
    name: names.get(k)?.name ?? '',
    nameAr: names.get(k)?.nameAr ?? null,
  }))(ctx, options)
  return built
}

const byPerson: Builder = async (ctx, options) => {
  const names = await namesOfPeople(ctx)
  return simple(sql`coalesce(s.staff_id::text, '')`, (k) => {
    const person = names.get(k)
    return person ? { name: person.name, nameAr: person.nameAr } : { code: 'no_one' }
  })(ctx, options)
}

const GROUPINGS: Record<CustomGroup, Builder> = {
  day: days,
  weekday: weekdays,
  hour: hours,
  channel: channels,
  table: tables,
  staff: byPerson,
  branch: byBranch,
  dish: items,
  section: sections,
}

/** A report somebody put together: one of the groupings above, with only the columns asked for. */
const custom: Builder = async (ctx, options) => {
  const built = await GROUPINGS[options.by ?? 'day'](ctx, options)
  const wanted = new Set(options.show?.split(',').filter(Boolean))
  const keep = built.columns.flatMap((c, i) => (wanted.size === 0 || wanted.has(c.key) ? [i] : []))
  // A choice that names no column of this grouping shows them all rather than an empty table.
  const picked = keep.length > 0 ? keep : built.columns.map((_, i) => i)
  const pick = <T>(values: readonly T[]) => picked.map((i) => values[i] as T)
  return {
    ...built,
    columns: pick(built.columns),
    rows: built.rows.map((row) => ({ ...row, values: pick(row.values) })),
    totals: pick(built.totals),
  }
}

const BUILDERS: Record<ReportKind, Builder> = {
  custom,
  days,
  hours,
  weekdays,
  items,
  sections,
  brands,
  channels,
  staff,
  tables,
  methods,
  tax,
  voids,
  discounts,
  refunds,
  profit_dishes: profitDishes,
  profit_channels: profitChannels,
  prime,
  branches,
}

const NEEDS_COST: readonly ReportKind[] = ['profit_dishes', 'profit_channels', 'prime']
/** Lists of single events, where there is no row to set beside another. */
const LISTS: readonly ReportKind[] = ['voids', 'discounts', 'refunds']

const MOST_DAYS = 1_100

/** The company's own holiday calendar for the years of the period and the year before each. */
async function holidayDates(ctx: Ctx, range: { from: string; to: string }) {
  const first = Number(range.from.slice(0, 4)) - 1
  const days: { date: string; name: string }[] = []
  for (let year = first; year <= Number(range.to.slice(0, 4)); year++) {
    days.push(...(await holidaysOf(ctx, year)).days)
  }
  return days
}

export async function report(ctx: Ctx, kind: ReportKind, input: InsightQuery): Promise<InsightReport> {
  if (input.to < input.from) throw invalid('bad_period', 'The period ends before it starts')
  // Some reports are worked out day by day: a period of centuries would hold the database for hours.
  if (daysBetween(input.from, input.to) >= MOST_DAYS) {
    throw invalid('report_too_long', 'Ask for at most three years at a time')
  }
  const allowed = await branchesFor(ctx, 'insights.view', input.branchId)
  const seeCost = allowed.every((b) => ctx.inBranch(b.id).can('stock.view_cost'))
  if (NEEDS_COST.includes(kind) && !seeCost) throw forbidden('stock.view_cost')
  const branchIds = allowed.map((b) => b.id)
  const range = { from: input.from, to: input.to }
  const previous = previousRange(
    range,
    input.compare,
    undefined,
    input.compare === 'holiday' ? await holidayDates(ctx, range) : [],
  )
  const build = (r: { from: string; to: string }) =>
    BUILDERS[kind](ctx, {
      scope: { ...r, branchIds },
      group: input.group,
      hour: input.hour,
      seeCost,
      by: input.by,
      show: input.show,
      channel: input.channel,
    })
  const now = await build(range)
  const before = previous ? await build(previous) : null
  // A day is set beside the day that far back, not beside the same date.
  const offset = previous ? daysBetween(previous.from, range.from) : 0
  const keyOf =
    kind === 'days' || kind === 'prime' || (kind === 'custom' && (input.by ?? 'day') === 'day')
      ? (key: string) => addDays(key, offset)
      : undefined
  return {
    report: kind,
    range,
    previousRange: previous,
    columns: now.columns,
    rows: besides(now.rows, LISTS.includes(kind) ? null : (before?.rows ?? null), keyOf),
    totals: now.totals,
    previousTotals: before?.totals ?? null,
    costIncomplete: now.incomplete ?? false,
  }
}
