import type { LostSales } from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { itemIndex } from '../../catalog/index.ts'
import { abandonedAfterWaiting } from '../../ordering/index.ts'
import { turnedAway } from '../../reservations/index.ts'
import { lostIn, type Piece, pieces, type Usual } from '../domain/lost.ts'
import { branchesFor } from './access.ts'
import { within } from './totals.ts'

const HISTORY_DAYS = 28

interface Dish {
  minutesOut: number
  qty: number
  netFils: number
  /** Some of the time could not be compared with an earlier week. */
  unknown: boolean
}

/** Adds to `dishes` what each dish of one branch would have sold while it was off. */
async function outDishes(
  ctx: Ctx,
  branch: { id: string; closingHour: number },
  from: string,
  to: string,
  dishes: Map<string, Dish>,
) {
  const now = ctx.now.getTime()
  const rows = await ctx.tx
    .selectFrom('insights.outage')
    .select(['menuItemId', 'fromAt', 'toAt'])
    .where('branchId', '=', branch.id)
    // A day of margin on each side: the exact business days are cut below.
    .where('fromAt', '<', `${addDays(to, 2)}T00:00:00Z`)
    .where((eb) => eb.or([eb('toAt', 'is', null), eb('toAt', '>=', `${addDays(from, -30)}T00:00:00Z`)]))
    .orderBy('fromAt')
    .execute()
  if (rows.length === 0) return

  const off = new Map<string, { all: Piece[]; days: Set<string> }>()
  for (const row of rows) {
    const end = row.toAt ? Date.parse(row.toAt) : now
    const cut = pieces(Date.parse(row.fromAt), Math.min(end, now), branch.closingHour)
    const entry = off.get(row.menuItemId) ?? { all: [], days: new Set<string>() }
    for (const piece of cut) entry.days.add(piece.day)
    entry.all.push(...cut.filter((p) => p.day >= from && p.day <= to))
    off.set(row.menuItemId, entry)
  }

  const scope = { from: addDays(from, -HISTORY_DAYS), to, branchIds: [branch.id] }
  const traded = await sql<{ day: string }>`
    select distinct s.business_day as day from insights.sale s
    where ${within(scope, 's')} and s.doc = 'invoice'`.execute(ctx.tx)
  const { rows: sold } = await sql<{ item: string; day: string; hour: number; qty: string; net: string }>`
    select l.menu_item_id as item, l.business_day as day, s.hour, sum(l.qty) as qty, sum(l.net_fils) as net
    from insights.sale_line l
    join insights.sale s on s.id = l.sale_id and s.doc = 'invoice' and s.replaces_invoice_id is null
    where ${within(scope, 'l')} and l.menu_item_id = any(${[...off.keys()]}::uuid[])
    group by 1, 2, 3`.execute(ctx.tx)
  const tradedDays = new Set(traded.rows.map((r) => r.day))
  const byItem = Map.groupBy(sold, (r) => r.item)

  for (const [item, entry] of off) {
    if (entry.all.length === 0) continue
    const usual: Usual = {
      traded: tradedDays,
      sold: new Map(
        (byItem.get(item) ?? []).map((r) => [
          `${r.day} ${r.hour}`,
          { qty: Number(r.qty), netFils: Number(r.net) },
        ]),
      ),
    }
    const dish = dishes.get(item) ?? { minutesOut: 0, qty: 0, netFils: 0, unknown: false }
    dish.minutesOut += Math.round(entry.all.reduce((n, p) => n + p.share, 0) * 60)
    const lost = lostIn(entry.all, usual, entry.days)
    if (lost) {
      dish.qty += lost.qty
      dish.netFils += lost.netFils
    } else {
      dish.unknown = true
    }
    dishes.set(item, dish)
  }
}

/** What a guest at a table usually brought in the last four weeks, before VAT. Null without any. */
async function spendPerGuest(ctx: Ctx, branchIds: string[], to: string): Promise<number | null> {
  const scope = { from: addDays(to, -HISTORY_DAYS), to, branchIds }
  const { rows } = await sql<{ net: string | null; guests: string | null }>`
    select sum(s.net_fils) as net, sum(coalesce(s.covers, 2)) as guests from insights.sale s
    where ${within(scope, 's')} and s.doc = 'invoice' and s.replaces_invoice_id is null
      and s.table_name is not null`.execute(ctx.tx)
  const guests = Number(rows[0]?.guests ?? 0)
  return guests > 0 ? Number(rows[0]?.net ?? 0) / guests : null
}

/**
 * What was not sold because a dish was off sale, because the kitchen kept guests waiting until they gave up, or
 * because no table came free. An estimate, and only of what the system saw happen.
 */
export async function lostSales(
  ctx: Ctx,
  query: { from: string; to: string; branchId?: string | undefined },
): Promise<LostSales> {
  const branches = await branchesFor(ctx, 'insights.view', query.branchId)
  const dishes = new Map<string, Dish>()
  const kitchen = { lines: 0, fils: 0 }
  const tables = { parties: 0, guests: 0 }
  for (const branch of branches) {
    await outDishes(ctx, branch, query.from, query.to, dishes)
    const inBranch = ctx.inBranch(branch.id)
    const waited = await abandonedAfterWaiting(inBranch, query.from, query.to)
    kitchen.lines += waited.lines
    kitchen.fils += waited.netFils
    const away = await turnedAway(inBranch, query.from, query.to)
    tables.parties += away.parties
    tables.guests += away.guests
  }
  const spend = await spendPerGuest(
    ctx,
    branches.map((b) => b.id),
    query.to,
  )
  const tablesFils = spend === null ? null : Math.round(spend * tables.guests)
  const names = new Map((await itemIndex(ctx)).map((i) => [i.id, i]))
  const rows = [...dishes]
    .map(([menuItemId, d]) => ({
      menuItemId,
      name: names.get(menuItemId)?.name ?? '',
      nameAr: names.get(menuItemId)?.nameAr ?? null,
      minutesOut: d.minutesOut,
      qty: d.qty,
      fils: d.unknown && d.qty === 0 ? null : d.netFils,
    }))
    .sort((a, b) => (b.fils ?? 0) - (a.fils ?? 0) || b.minutesOut - a.minutesOut)
  return {
    dishes: rows,
    kitchen,
    tables: { ...tables, fils: tables.guests === 0 ? 0 : tablesFils },
    totalFils: rows.reduce((n, d) => n + (d.fils ?? 0), 0) + kitchen.fils + (tablesFils ?? 0),
  }
}
