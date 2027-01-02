import type { SeatsAnswer } from '@mubinflow/contracts'
import { daysBetween } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import { getFloorPlan, listTables } from '../../floor/index.ts'
import { shareFils, weakTables } from '../domain/seats.ts'
import { branchesFor } from './access.ts'
import { within } from './totals.ts'

const MOST_DAYS = 400

export async function seats(
  ctx: Ctx,
  query: { from: string; to: string; branchId: string },
): Promise<SeatsAnswer> {
  if (query.to < query.from) throw invalid('bad_period', 'The period ends before it starts')
  if (daysBetween(query.from, query.to) >= MOST_DAYS) {
    throw invalid('report_too_long', 'Ask for at most three years at a time')
  }
  const [branch] = await branchesFor(ctx, 'insights.view', query.branchId)
  const here = ctx.inBranch(branch?.id as string)
  const tables = await listTables(here)
  const areas = (await getFloorPlan(here)).areas
  const scope = { from: query.from, to: query.to, branchIds: [here.branch] }

  // The same rows and figure as the sales report by table.
  const { rows: bills } = await sql<{
    table: string
    day: string
    weekday: number
    hour: number
    net: string
    bills: string
    covers: string
  }>`
    select s.table_name as "table", s.business_day as day, extract(isodow from s.business_day)::int as weekday,
      s.hour, sum(s.net_fils) as net,
      count(*) filter (where s.doc = 'invoice' and s.replaces_invoice_id is null) as bills,
      coalesce(sum(s.covers) filter (where s.doc = 'invoice' and s.replaces_invoice_id is null), 0) as covers
    from insights.sale s where ${within(scope, 's')} and s.table_name is not null
    group by 1, 2, 3, 4`.execute(ctx.tx)
  const { rows: traded } = await sql<{ day: string; weekday: number }>`
    select distinct s.business_day as day, extract(isodow from s.business_day)::int as weekday
    from insights.sale s where ${within(scope, 's')}`.execute(ctx.tx)

  const byName = new Map(tables.map((t) => [t.name, t]))
  const found = new Map(tables.map((t) => [t.id, { bills: 0, guests: 0, netFils: 0 }]))
  const slots = new Map<string, number>()
  let onTablesFils = 0
  let unknownTableFils = 0
  for (const row of bills) {
    // A party over several tables is named with all of them.
    const named = row.table.split(', ').flatMap((name) => byName.get(name) ?? [])
    const net = Number(row.net)
    if (named.length === 0) {
      unknownTableFils += net
      continue
    }
    onTablesFils += net
    const shares = shareFils(net, named.length)
    for (const [i, table] of named.entries()) {
      const sum = found.get(table.id) as { bills: number; guests: number; netFils: number }
      sum.netFils += shares[i] as number
      // Bills and guests are counted once, at the first table.
      if (i === 0) {
        sum.bills += Number(row.bills)
        sum.guests += Number(row.covers)
      }
    }
    slots.set(`${row.weekday} ${row.hour}`, (slots.get(`${row.weekday} ${row.hour}`) ?? 0) + net)
  }

  const days = traded.length
  const total = tables.reduce((n, t) => n + t.seats, 0)
  const perSeatDay = (netFils: number, count: number) =>
    count && days ? Math.round(netFils / count / days) : 0
  const list = tables.map((t) => {
    const sum = found.get(t.id) as { bills: number; guests: number; netFils: number }
    return {
      id: t.id,
      name: t.name,
      areaId: t.areaId,
      seats: t.seats,
      ...sum,
      perSeatDayFils: perSeatDay(sum.netFils, t.seats),
    }
  })
  const weak = weakTables(
    list.map((t) => t.perSeatDayFils),
    days,
  )
  const daysOn = Map.groupBy(traded, (d) => d.weekday)
  return {
    from: query.from,
    to: query.to,
    days,
    seats: total,
    tables: list
      .map((t, i) => ({ ...t, weak: weak[i] ?? false }))
      .sort((a, b) => b.perSeatDayFils - a.perSeatDayFils || a.name.localeCompare(b.name)),
    areas: areas
      .map((area) => {
        const its = list.filter((t) => t.areaId === area.id)
        const netFils = its.reduce((n, t) => n + t.netFils, 0)
        const count = its.reduce((n, t) => n + t.seats, 0)
        return {
          id: area.id,
          name: area.name,
          nameAr: area.nameAr,
          seats: count,
          netFils,
          perSeatDayFils: perSeatDay(netFils, count),
        }
      })
      .filter((a) => a.seats > 0),
    slots: [...slots]
      .map(([key, net]) => {
        const [weekday = 0, hour = 0] = key.split(' ').map(Number)
        const count = daysOn.get(weekday)?.length ?? 1
        return { weekday, hour, perSeatFils: total ? Math.round(net / total / count) : 0 }
      })
      .sort((a, b) => a.weekday - b.weekday || a.hour - b.hour),
    onTablesFils,
    unknownTableFils,
  }
}
