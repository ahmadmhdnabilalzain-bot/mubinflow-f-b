import type { AttentionItem, OwnerHome } from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { runsCompanyWork } from '../../../platform/responsibility.ts'
import { listBranches } from '../../identity/index.ts'
import { profitNowFigures } from '../../ledger/index.ts'
import { lateTickets, openOrders } from '../../ordering/index.ts'
import { openDrawers } from '../../payments/index.ts'
import { stockList } from '../../stock/index.ts'
import { ALERT_DEFAULTS, dirhams } from '../domain/alerts.ts'
import { hoursOfDay } from '../domain/hours.ts'
import { branchesFor } from './access.ts'
import { alertRules } from './alerts.ts'
import { tradingDay } from './signals.ts'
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
    profit = {
      netFils: figures.reduce((sum, f) => sum + f.leftFils, 0),
      staffEstimated: figures.some((f) => f.staffEstimated),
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

  const sellersFrom = addDays(day, 1 - SELLER_DAYS)
  const period = { from: sellersFrom, to: day, branchIds }
  const pick = (worst: boolean) => async (group: 'food' | 'drinks') =>
    sellers(ctx, period, { worst, limit: SELLERS, group })

  return {
    businessDay: day,
    salesFils: sales.netFils,
    orders: sales.orders,
    lastWeek: { salesFils: before.netFils, orders: before.orders },
    lastWeekDayFils: wholeDay.netFils,
    profit,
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
