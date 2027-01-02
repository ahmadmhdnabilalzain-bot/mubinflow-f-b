import type { AttentionItem, OwnerHome } from '@mubinflow/contracts'
import { addDays, UAE_OFFSET_MINUTES } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { runsCompanyWork } from '../../../platform/responsibility.ts'
import { sellableMenu } from '../../catalog/index.ts'
import { listBranches } from '../../identity/index.ts'
import { profitNowFigures } from '../../ledger/index.ts'
import { lateTickets, openOrders } from '../../ordering/index.ts'
import { openDrawers } from '../../payments/index.ts'
import { type StaffToday, staffToday } from '../../people/index.ts'
import { bookedParties } from '../../reservations/index.ts'
import { stockList } from '../../stock/index.ts'
import { ALERT_DEFAULTS, dirhams } from '../domain/alerts.ts'
import { hoursOfDay } from '../domain/hours.ts'
import { shareOfDay } from '../domain/so-far.ts'
import { branchesFor } from './access.ts'
import { alertRules } from './alerts.ts'
import { forecast } from './forecast.ts'
import { tradingDay } from './signals.ts'
import { suggestedActions } from './suggestions.ts'
import { salesBetween, sellers, within } from './totals.ts'

const SELLERS = 3
const SELLER_DAYS = 7

export async function home(ctx: Ctx, branchId?: string): Promise<OwnerHome> {
  const allowed = await branchesFor(ctx, 'insights.view', branchId)
  const first = allowed[0]?.id as string
  const branchIds = allowed.map((b) => b.id)
  const day = await tradingDay(ctx, first)
  const weekAgo = addDays(day, -7)
  const sameTime = new Date(ctx.now.getTime() - 7 * 86_400_000).toISOString()
  const today = { from: day, to: day, branchIds }
  const earlier = { from: weekAgo, to: weekAgo, branchIds }

  const sales = await salesBetween(ctx, today)
  const before = await salesBetween(ctx, earlier, sameTime)
  const wholeDay = await salesBetween(ctx, earlier)

  const may = (permission: Parameters<Ctx['can']>[0]) =>
    allowed.every((b) => ctx.inBranch(b.id).can(permission))
  let profit: OwnerHome['profit'] = null
  if (may('ledger.view') && (await runsCompanyWork(ctx))) {
    // The whole company, with what belongs to no branch, only for somebody who sees every branch.
    const whole = !branchId && allowed.length === (await listBranches(ctx)).length
    const figures = []
    for (const id of whole ? [undefined] : branchIds) {
      figures.push(await profitNowFigures(ctx, { from: day, to: day, ...(id ? { branchId: id } : {}) }))
    }
    // Wages and rent are booked for the whole day: only the part of the day that has passed counts against it yet.
    const share = await passed(ctx, branchIds, day, allowed[0]?.closingHour ?? 0)
    const fixed = figures.reduce((sum, f) => sum + (f.staffFils ?? 0) + (f.otherFils ?? 0), 0)
    profit = {
      netFils: figures.reduce((sum, f) => sum + f.leftFils, 0) + Math.round(fixed * (1 - share)),
      staffEstimated: figures.some((f) => f.staffEstimated),
      dayShareBp: Math.round(share * 10_000),
    }
  }

  const hours = await sql<{ hour: number; today: string; before: string }>`
    select s.hour, coalesce(sum(s.net_fils) filter (where s.business_day = ${day}), 0) as today,
      coalesce(sum(s.net_fils) filter (where s.business_day = ${weekAgo}), 0) as before
    from insights.sale s where s.business_day in (${day}, ${weekAgo})
      and s.branch_id = any(${branchIds}::uuid[]) group by s.hour order by s.hour`.execute(ctx.tx)

  // Open tables, drawers and the floor are of one branch: the one asked for, or the only one.
  const one = allowed.length === 1 ? ctx.inBranch(first) : null
  const openTables = one ? await openOrders(one) : null
  const drawers = one && may('ledger.view') ? await openDrawers(one) : null

  const yesterday = await dayResult(ctx, branchIds, addDays(day, -1), profit !== null, branchId)
  const onSale = await onSaleNow(ctx, branchIds)
  const sellersFrom = addDays(day, 1 - SELLER_DAYS)
  const period = { from: sellersFrom, to: day, branchIds }
  const pick = (worst: boolean) => async (group: 'food' | 'drinks') =>
    // A dish nobody ordered because it is not offered today, such as a brunch on a Tuesday, is no slow seller.
    sellers(ctx, period, { worst, limit: SELLERS, group, ...(worst ? { onSale } : {}) })

  return {
    businessDay: day,
    salesFils: sales.netFils,
    orders: sales.orders,
    lastWeek: { salesFils: before.netFils, orders: before.orders },
    lastWeekDayFils: wholeDay.netFils,
    profit,
    yesterday,
    tonight: await tonight(ctx, branchIds, day, branchId),
    staff: await staffNow(ctx, branchIds),
    actions: may('stock.view_cost') ? await waiting(ctx) : null,
    hours: hoursOfDay(
      hours.rows.map((r) => ({ hour: r.hour, salesFils: Number(r.today), lastWeekFils: Number(r.before) })),
      allowed[0]?.closingHour ?? 0,
      (hour) => ({ hour, salesFils: 0, lastWeekFils: 0 }),
    ),
    openTables,
    drawers,
    best: { food: await pick(false)('food'), drinks: await pick(false)('drinks') },
    worst: { food: await pick(true)('food'), drinks: await pick(true)('drinks') },
    sellersFrom,
    attention: await attention(ctx, branchIds, day),
  }
}

/** What needs somebody today, each line leading to where it is solved. The same rules and figures as the alerts. */
async function attention(ctx: Ctx, branchIds: string[], day: string): Promise<AttentionItem[]> {
  const rules = new Map((await alertRules(ctx)).map((r) => [r.kind, r]))
  const items: AttentionItem[] = []
  const add = (kind: AttentionItem['kind'], params: AttentionItem['params']) => {
    const { severity, link } = ALERT_DEFAULTS[kind]
    items.push({ kind, severity, link, params })
  }
  const today = { from: day, to: day, branchIds }

  const { rows: voids } = await sql<{ value: string; after: string; afterValue: string }>`
    select coalesce(sum(value_fils), 0) as value, count(*) filter (where after_bill) as after,
      coalesce(sum(value_fils) filter (where after_bill), 0) as "afterValue"
    from insights.void v where ${within(today, 'v')}`.execute(ctx.tx)
  const voided = voids[0] as (typeof voids)[number]
  if (Number(voided.after) > 0) {
    add('void_after_bill', { count: Number(voided.after), value: dirhams(Number(voided.afterValue)) })
  }
  const limit = rules.get('high_voids')?.threshold ?? 0
  if (Number(voided.value) > 0 && Number(voided.value) >= limit) {
    add('high_voids', { value: dirhams(Number(voided.value)) })
  }

  const prints = await sql<{ count: string }>`
    select count(*) as count from insights.bill_print p
    where ${within(today, 'p')} and p.copy >= ${rules.get('reprints')?.threshold ?? 3}`.execute(ctx.tx)
  const reprints = Number(prints.rows[0]?.count ?? 0)
  if (reprints > 0) add('reprints', { count: reprints })

  const short = await sql<{ value: string }>`
    select coalesce(sum(expected_fils - counted_fils), 0) as value from insights.drawer_count d
    where ${within(today, 'd')} and expected_fils - counted_fils >= ${rules.get('cash_short')?.threshold ?? 0}
      and expected_fils > counted_fils`.execute(ctx.tx)
  const missing = Number(short.rows[0]?.value ?? 0)
  if (missing > 0) add('cash_short', { value: dirhams(missing) })

  const below = await sql<{ count: string }>`
    select count(distinct l.menu_item_id) as count from insights.sale_line l
    where ${within(today, 'l')} and l.costed and not l.incomplete and l.net_fils > 0 and l.net_fils < l.cost_fils`.execute(
    ctx.tx,
  )
  const dishes = Number(below.rows[0]?.count ?? 0)
  if (dishes > 0) add('below_cost', { count: dishes })

  let late = 0
  let low = 0
  for (const branchId of branchIds) {
    const branch = ctx.inBranch(branchId)
    if (branch.can('ordering.take_orders') || branch.can('ordering.view_history')) {
      late += (await lateTickets(branch, rules.get('late_orders')?.threshold ?? 0)).length
    }
    if (branch.can('stock.view')) {
      low += (await stockList(branch)).filter(
        (i) => i.reorderQty !== null && i.onHandQty <= i.reorderQty,
      ).length
    }
  }
  if (late > 0) add('late_orders', { count: late })
  if (low > 0) add('low_stock', { count: low })
  return items.sort((a, b) => Number(b.severity === 'critical') - Number(a.severity === 'critical'))
}

/** How much of a usual trading day has passed, from the hours that sold in the last four weeks. */
async function passed(ctx: Ctx, branchIds: string[], day: string, closingHour: number): Promise<number> {
  const { rows } = await sql<{ hour: number }>`
    select distinct s.hour from insights.sale s where s.business_day >= ${addDays(day, -28)}
      and s.business_day < ${day} and s.branch_id = any(${branchIds}::uuid[]) and s.order_id is not null`.execute(
    ctx.tx,
  )
  const clock = new Date(ctx.now.getTime() + UAE_OFFSET_MINUTES * 60_000)
  return shareOfDay(
    rows.map((r) => r.hour),
    { hour: clock.getUTCHours(), minute: clock.getUTCMinutes() },
    closingHour,
  )
}

async function dayResult(
  ctx: Ctx,
  branchIds: string[],
  day: string,
  withProfit: boolean,
  branchId?: string,
): Promise<OwnerHome['yesterday']> {
  const range = { from: day, to: day, branchIds }
  const sales = await salesBetween(ctx, range)
  if (sales.orders === 0 && sales.netFils === 0) return null
  let profitFils: number | null = null
  if (withProfit) {
    const whole = !branchId && branchIds.length === (await listBranches(ctx)).length
    profitFils = 0
    for (const id of whole ? [undefined] : branchIds) {
      profitFils += (await profitNowFigures(ctx, { from: day, to: day, ...(id ? { branchId: id } : {}) }))
        .leftFils
    }
  }
  const voids = await sql<{ count: string; value: string | null }>`
    select count(*) as count, sum(v.value_fils) as value from insights.void v
    where v.business_day = ${day} and v.branch_id = any(${branchIds}::uuid[])`.execute(ctx.tx)
  const [best] = await sellers(ctx, range, { worst: false, limit: 1 })
  return {
    businessDay: day,
    salesFils: sales.netFils,
    orders: sales.orders,
    profitFils,
    voids: Number(voids.rows[0]?.count ?? 0),
    voidsFils: Number(voids.rows[0]?.value ?? 0),
    best: best ? { name: best.name, nameAr: best.nameAr } : null,
  }
}

async function tonight(
  ctx: Ctx,
  branchIds: string[],
  day: string,
  branchId?: string,
): Promise<OwnerHome['tonight']> {
  const today = (await forecast(ctx, branchId)).days[0]
  let bookings = 0
  for (const id of branchIds) bookings += (await bookedParties(ctx.inBranch(id), day, day)).length
  return {
    expectedFils: today && today.basedOn > 0 ? today.salesFils : null,
    basedOn: today?.basedOn ?? 0,
    bookings,
    bookedGuests: today?.bookedGuests ?? 0,
    bookedValueFils: today?.bookedValueFils ?? null,
  }
}

async function staffNow(ctx: Ctx, branchIds: string[]): Promise<OwnerHome['staff']> {
  if (!branchIds.every((id) => ctx.inBranch(id).can('people.manage_attendance'))) return null
  const all: StaffToday[] = []
  for (const id of branchIds) all.push(await staffToday(ctx.inBranch(id)))
  return {
    here: all.reduce((sum, s) => sum + s.here, 0),
    expected: all.reduce((sum, s) => sum + s.expected, 0),
    missing: all.flatMap((s) => s.missing),
  }
}

async function waiting(ctx: Ctx): Promise<OwnerHome['actions']> {
  const { actions } = await suggestedActions(ctx)
  return { count: actions.length, worthFils: actions.reduce((sum, a) => sum + a.worthFils, 0) }
}

/** What a guest could order in one of these branches right now. */
async function onSaleNow(ctx: Ctx, branchIds: string[]): Promise<Set<string>> {
  const found = new Set<string>()
  for (const id of branchIds) {
    const menu = await sellableMenu(ctx.inBranch(id), { channel: 'waiter' })
    for (const item of menu.items) if (!item.soldOut) found.add(item.id)
  }
  return found
}
