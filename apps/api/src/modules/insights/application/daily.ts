import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import type { Scope } from './totals.ts'
import { within } from './totals.ts'

/** Day by day figures, as the reports by day and by dish add them up. */

export interface DaySales {
  day: string
  branchId: string
  netFils: number
  bills: number
}

export async function dailySales(ctx: Ctx, scope: Scope): Promise<DaySales[]> {
  const { rows } = await sql<{ day: string; branchId: string; net: string; bills: string }>`
    select s.business_day as day, s.branch_id as "branchId", sum(s.net_fils) as net,
      count(*) filter (where s.doc = 'invoice' and s.replaces_invoice_id is null) as bills
    from insights.sale s where ${within(scope, 's')} group by 1, 2`.execute(ctx.tx)
  return rows.map((r) => ({
    day: r.day,
    branchId: r.branchId,
    netFils: Number(r.net),
    bills: Number(r.bills),
  }))
}

export interface DishDay {
  day: string
  branchId: string
  menuItemId: string
  qty: number
  netFils: number
  costFils: number
  /** Some of the cost is not known. */
  incomplete: boolean
}

export async function dailyDishes(ctx: Ctx, scope: Scope, ids: readonly string[]): Promise<DishDay[]> {
  if (ids.length === 0) return []
  const { rows } = await sql<{
    day: string
    branchId: string
    item: string
    qty: string
    net: string
    cost: string
    incomplete: boolean
  }>`
    select l.business_day as day, l.branch_id as "branchId", l.menu_item_id as item, sum(l.qty) as qty,
      sum(l.net_fils) as net, sum(l.cost_fils) as cost,
      bool_or(l.incomplete or (not l.costed and l.qty > 0)) as incomplete
    from insights.sale_line l
    where ${within(scope, 'l')} and l.menu_item_id = any(${[...ids]}::uuid[])
    group by 1, 2, 3`.execute(ctx.tx)
  return rows.map((r) => ({
    day: r.day,
    branchId: r.branchId,
    menuItemId: r.item,
    qty: Number(r.qty),
    netFils: Number(r.net),
    costFils: Number(r.cost),
    incomplete: r.incomplete,
  }))
}
