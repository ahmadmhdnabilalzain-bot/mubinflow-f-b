import type { BestSeller } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { itemIndex } from '../../catalog/index.ts'

/** The sums that the dashboard, the reports and the summary share, so that they can never disagree. */

export interface Scope {
  from: string
  to: string
  branchIds: readonly string[]
}

export const within = (scope: Scope, alias: string) => {
  const at = (column: string) => sql.ref(`${alias}.${column}`)
  return sql<boolean>`${at('business_day')} between ${scope.from} and ${scope.to}
    and ${at('branch_id')} = any(${[...scope.branchIds]}::uuid[])`
}

/** A bill that was only issued again to correct its buyer is neither a second sale nor a refund. */
export const isRefund = (
  alias: string,
) => sql<boolean>`${sql.ref(`${alias}.doc`)} = 'credit_note' and not exists (
  select 1 from insights.sale r where r.company_id = ${sql.ref(`${alias}.company_id`)}
    and r.replaces_invoice_id = ${sql.ref(`${alias}.invoice_id`)})`

export interface SalesTotals {
  orders: number
  netFils: number
  totalFils: number
  discountFils: number
  /** What was given back, as a positive amount. */
  refundFils: number
}

/** upTo: only sales issued before this moment, to set a running day beside the same part of an earlier one. */
export async function salesBetween(ctx: Ctx, scope: Scope, upTo?: string): Promise<SalesTotals> {
  const { rows } = await sql<Record<keyof SalesTotals, string>>`
    select count(distinct coalesce(s.order_id, s.invoice_id)) filter (where s.doc = 'invoice') as "orders",
      coalesce(sum(s.net_fils), 0) as "netFils",
      coalesce(sum(s.total_fils), 0) as "totalFils",
      coalesce(sum(s.discount_fils), 0) as "discountFils",
      coalesce(-sum(s.total_fils) filter (where ${isRefund('s')}), 0) as "refundFils"
    from insights.sale s
    where ${within(scope, 's')} ${upTo ? sql`and s.issued_at < ${upTo}` : sql``}`.execute(ctx.tx)
  const row = rows[0] as Record<string, string>
  return {
    orders: Number(row.orders),
    netFils: Number(row.netFils),
    totalFils: Number(row.totalFils),
    discountFils: Number(row.discountFils),
    refundFils: Number(row.refundFils),
  }
}

export const GROUP_TYPES = { food: ['food'], drinks: ['drink', 'alcohol'] } as const

/**
 * Best or worst sellers of food and drinks together or apart, by how many were sold. The worst include dishes on the
 * menu that nobody ordered at all.
 */
export async function sellers(
  ctx: Ctx,
  scope: Scope,
  options: {
    worst: boolean
    limit: number
    group?: keyof typeof GROUP_TYPES
    /** Only these dishes count as unsold: one that is not offered now was not turned down by anybody. */
    onSale?: ReadonlySet<string>
  },
): Promise<BestSeller[]> {
  const types: string[] = options.group
    ? [...GROUP_TYPES[options.group]]
    : [...GROUP_TYPES.food, ...GROUP_TYPES.drinks]
  const { rows } = await sql<{
    key: string
    name: string
    nameAr: string | null
    qty: string
    net: string
  }>`
    select coalesce(l.menu_item_id::text, l.name) as key, max(l.name) as name, max(l.name_ar) as "nameAr",
      sum(l.qty) as qty, sum(l.net_fils) as net
    from insights.sale_line l
    -- A catering deposit or a gift card is invoiced without an order: money taken, but no dish sold.
    join insights.sale s on s.id = l.sale_id and s.order_id is not null
    where ${within(scope, 'l')} and l.type = any(${types})
    group by 1`.execute(ctx.tx)
  const sold = new Map(
    rows.map((r) => [
      r.key,
      { key: r.key, name: r.name, nameAr: r.nameAr, qty: Number(r.qty), netFils: Number(r.net) },
    ]),
  )
  if (options.worst && sold.size > 0) {
    for (const item of await itemIndex(ctx)) {
      if (item.status !== 'active' || !types.includes(item.type) || sold.has(item.id)) continue
      if (options.onSale && !options.onSale.has(item.id)) continue
      sold.set(item.id, { key: item.id, name: item.name, nameAr: item.nameAr, qty: 0, netFils: 0 })
    }
  }
  return [...sold.values()]
    .filter((s) => options.worst || s.qty > 0)
    .sort((a, b) =>
      options.worst
        ? a.qty - b.qty || a.netFils - b.netFils || a.name.localeCompare(b.name)
        : b.qty - a.qty || b.netFils - a.netFils || a.name.localeCompare(b.name),
    )
    .slice(0, options.limit)
}
