import type { DemandForecast } from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import { holidayYear } from '@mubinflow/uae-rules'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { itemIndex } from '../../catalog/index.ts'
import { bookedParties } from '../../reservations/index.ts'
import { eventDishes } from '../../segments/index.ts'
import {
  type Calendar,
  DAY_PARTS,
  expectDay,
  kindOf,
  misses,
  NEEDED,
  partOf,
  seasonFactorBp,
} from '../domain/demand.ts'
import { inRamadan } from '../domain/periods.ts'
import { eventDays, liftOn } from '../domain/town.ts'
import { branchesFor } from './access.ts'
import { holidaysAround, salesHistory } from './forecast.ts'
import { tradingDay } from './signals.ts'
import { GROUP_TYPES, within } from './totals.ts'
import { townFor } from './town-events.ts'

/** A bill without a number of guests counts as this many, as the rota does. */
const USUAL_COVERS = 2

function calendarAround(
  day: string,
): Calendar & { named(date: string): { name: string; nameAr: string } | null } {
  const year = Number(day.slice(0, 4))
  const days = new Map(
    [year - 2, year - 1, year, year + 1].flatMap((y) => holidayYear(y)?.days ?? []).map((d) => [d.date, d]),
  )
  return {
    isRamadan: inRamadan,
    holiday: (date) => days.get(date)?.name,
    named: (date) => {
      const found = days.get(date)
      return found ? { name: found.name, nameAr: found.nameAr } : null
    },
  }
}

export interface DemandContext {
  today: string
  calendar: ReturnType<typeof calendarAround>
  history: Map<string, { guests: number; dishes: Map<string, number[]> }>
}

/** What this branch sold of each dish, by day and part of the day, as far back as last year's season. */
export async function demandHistory(
  ctx: Ctx,
  branch: { id: string; closingHour: number },
): Promise<DemandContext> {
  const today = await tradingDay(ctx, branch.id)
  const scope = { from: addDays(today, -800), to: addDays(today, -1), branchIds: [branch.id] }
  const types = [...GROUP_TYPES.food, ...GROUP_TYPES.drinks]
  const { rows } = await sql<{ day: string; hour: number; item: string; qty: string }>`
    select l.business_day as day, s.hour, l.menu_item_id as item, sum(l.qty) as qty
    from insights.sale_line l
    join insights.sale s on s.id = l.sale_id and s.order_id is not null
    where ${within(scope, 'l')} and l.menu_item_id is not null and l.type = any(${types})
    group by 1, 2, 3`.execute(ctx.tx)
  const guests = await sql<{ day: string; guests: string }>`
    select s.business_day as day, sum(coalesce(s.covers, ${USUAL_COVERS}::int)) as guests from insights.sale s
    where ${within(scope, 's')} and s.order_id is not null and s.doc = 'invoice'
      and s.replaces_invoice_id is null group by 1`.execute(ctx.tx)
  const history: DemandContext['history'] = new Map(
    guests.rows.map((r) => [r.day, { guests: Number(r.guests), dishes: new Map<string, number[]>() }]),
  )
  for (const row of rows) {
    const day = history.get(row.day)
    if (!day) continue
    const parts = day.dishes.get(row.item) ?? DAY_PARTS.map(() => 0)
    const part = DAY_PARTS.indexOf(partOf(row.hour, branch.closingHour))
    parts[part] = (parts[part] as number) + Number(row.qty)
    day.dishes.set(row.item, parts)
  }
  return { today, calendar: calendarAround(today), history }
}

/** What one branch is expected to sell on each of some coming days, with bookings and catering events. */
export async function expectedDays(
  ctx: Ctx,
  branch: { id: string; closingHour: number },
  dates: readonly string[],
) {
  const context = await demandHistory(ctx, branch)
  const { today, calendar, history } = context
  const here = ctx.inBranch(branch.id)
  const first = dates[0] as string
  const last = dates.at(-1) as string
  const bookings = await bookedParties(here, first, last)
  const events = await eventDishes(here, first, last)
  const town = await townFor(ctx, [branch.id])
  const taken = eventDays(town)
  const ordinary = new Map([...history].filter(([d]) => !taken.has(d)))
  const traded = await salesHistory(ctx, today, [branch.id])
  const days = dates.map((date) => {
    const on = liftOn(date, town, traded, holidaysAround(today))
    const bookedGuests = bookings
      .filter((b) => b.businessDay === date)
      .reduce((sum, b) => sum + b.partySize, 0)
    const seasonBp =
      kindOf(date, calendar) === 'normal' ? seasonFactorBp(date, today, history, calendar) : null
    const expected = expectDay(date, ordinary, calendar, bookedGuests, seasonBp, on.liftBp ?? 0)
    return {
      date,
      bookedGuests,
      seasonBp,
      town: on,
      ...expected,
      events: events.filter((e) => e.day === date),
    }
  })
  return { ...context, days }
}

export async function demand(ctx: Ctx, query: { branchId?: string; date?: string }): Promise<DemandForecast> {
  const branch = (await branchesFor(ctx, 'insights.view', query.branchId))[0] as {
    id: string
    closingHour: number
  }
  const date = query.date ?? addDays(await tradingDay(ctx, branch.id), 1)
  const { today, calendar, history, days } = await expectedDays(ctx, branch, [date])
  const day = days[0] as (typeof days)[number]
  const kind = kindOf(date, calendar)
  const miss = misses(today, history, calendar)
  const items = new Map((await itemIndex(ctx)).map((i) => [i.id, i]))
  const eventQty = new Map<string, number>()
  for (const e of day.events) eventQty.set(e.menuItemId, (eventQty.get(e.menuItemId) ?? 0) + e.qty)
  const ids = new Set([...day.dishes.keys(), ...eventQty.keys()])
  const dishes = [...ids]
    .flatMap((id) => {
      const item = items.get(id)
      if (!item) return []
      const parts = day.dishes.get(id) ?? DAY_PARTS.map(() => 0)
      const extra = eventQty.get(id) ?? 0
      const totalQty = parts.reduce((a, b) => a + b, extra)
      if (totalQty === 0) return []
      return [
        {
          menuItemId: id,
          name: item.name,
          nameAr: item.nameAr,
          parts,
          eventQty: extra,
          totalQty,
          missBp: miss.dishBp.get(id) ?? null,
        },
      ]
    })
    .sort((a, b) => b.totalQty - a.totalQty || a.name.localeCompare(b.name))
  return {
    date,
    kind,
    holiday: calendar.named(date),
    basedOn: day.basedOn,
    needed: NEEDED[kind],
    usualGuests: day.usualGuests,
    bookedGuests: day.bookedGuests,
    bookingBp: day.bookingBp,
    town: day.town,
    seasonBp: day.seasonBp,
    dishes,
    miss: { days: miss.days, bp: miss.allBp },
  }
}
