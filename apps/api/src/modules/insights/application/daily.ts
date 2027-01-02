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
  /** Guests of the bills, each table once. */
  guests: number
}

export async function dailySales(ctx: Ctx, scope: Scope): Promise<DaySales[]> {
  const { rows } = await sql<{ day: string; branchId: string; net: string; bills: string; guests: string }>`
    select g.day, g.branch_id as "branchId", sum(g.net) as net, count(*) filter (where g.is_bill) as bills,
      coalesce(sum(g.covers), 0) as guests
    from (
      select s.business_day as day, s.branch_id, s.net_fils as net,
        s.doc = 'invoice' and s.replaces_invoice_id is null as is_bill,
        -- A split table pays in several bills that each name all its guests: count them once.
        case when s.doc = 'invoice' and s.replaces_invoice_id is null
          and s.id = first_value(s.id) over (partition by coalesce(s.order_id, s.id) order by s.replaces_invoice_id nulls first, s.issued_at, s.id)
          then s.covers end as covers
      from insights.sale s where ${within(scope, 's')}
    ) g group by 1, 2`.execute(ctx.tx)
  return rows.map((r) => ({
    day: r.day,
    branchId: r.branchId,
    netFils: Number(r.net),
    bills: Number(r.bills),
    guests: Number(r.guests),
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
