import type { SalesForecast } from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import { holidayYear } from '@mubinflow/uae-rules'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { bookedParties } from '../../reservations/index.ts'
import { eventValues } from '../../segments/index.ts'
import { averageMiss, type DayHistory, estimate } from '../domain/forecast.ts'
import { eventDays, liftOn } from '../domain/town.ts'
import { branchesFor } from './access.ts'
import { tradingDay } from './signals.ts'
import { type Scope, within } from './totals.ts'
import { townFor } from './town-events.ts'

export const holidaysAround = (day: string): Set<string> => {
  const year = Number(day.slice(0, 4))
  return new Set([year - 1, year, year + 1].flatMap((y) => holidayYear(y)?.days.map((d) => d.date) ?? []))
}

/** What each day traded, by hour, as far back as the forecast looks: eight weeks of Ramadan days a year apart too. */
export async function salesHistory(ctx: Ctx, today: string, branchIds: string[]) {
  const scope = { from: addDays(today, -400), to: addDays(today, -1), branchIds }
  const { rows } = await sql<{ day: string; hour: number; net: string }>`
    select s.business_day as day, s.hour, sum(s.net_fils) as net from insights.sale s
    where ${within(scope, 's')} group by 1, 2`.execute(ctx.tx)
  const history = new Map<string, DayHistory & { hours: Map<number, number> }>()
  for (const row of rows) {
    const day = history.get(row.day) ?? { date: row.day, salesFils: 0, hours: new Map<number, number>() }
    day.salesFils += Number(row.net)
    day.hours.set(row.hour, Number(row.net))
    history.set(row.day, day)
  }
  return history
}

export async function forecast(ctx: Ctx, branchId?: string): Promise<SalesForecast> {
  const allowed = await branchesFor(ctx, 'insights.view', branchId)
  const today = await tradingDay(ctx, allowed[0]?.id as string)
  const branchIds = allowed.map((b) => b.id)
  const history = await salesHistory(ctx, today, branchIds)
  const holidays = holidaysAround(today)
  const town = await townFor(ctx, branchIds)
  const taken = eventDays(town)
  const ordinary = new Map([...history].filter(([d]) => !taken.has(d)))
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(today, i)
    const on = liftOn(date, town, history, holidays)
    // An ordinary day is learned from ordinary days, and what is on in town is put on top of it.
    const usual = estimate(date, ordinary, holidays)
    const factor = 1 + (on.liftBp ?? 0) / 10_000
    return {
      ...usual,
      salesFils: Math.round(usual.salesFils * factor),
      hours: usual.hours.map((h) => ({ hour: h.hour, salesFils: Math.round(h.salesFils * factor) })),
      town: on,
    }
  })
  // What would have been said on each of the last seven days, from what was known before it.
  const lastWeek = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(today, i - 7)
    const known = new Map([...history].filter(([d]) => d < date))
    return {
      date,
      expectedFils: estimate(date, known, holidays).salesFils,
      actualFils: history.get(date)?.salesFils ?? 0,
    }
  })
  const perGuestFils = await spendPerGuest(ctx, {
    from: addDays(today, -28),
    to: addDays(today, -1),
    branchIds,
  })
  const until = addDays(today, 6)
  const booked = new Map<string, number>()
  const events = new Map<string, number>()
  for (const branchId of branchIds) {
    const here = ctx.inBranch(branchId)
    for (const b of await bookedParties(here, today, until)) {
      booked.set(b.businessDay, (booked.get(b.businessDay) ?? 0) + b.partySize)
    }
    for (const e of await eventValues(here, today, until))
      events.set(e.day, (events.get(e.day) ?? 0) + e.totalFils)
  }
  return {
    days: days.map((d) => {
      const bookedGuests = booked.get(d.date) ?? 0
      return {
        ...d,
        bookedGuests,
        bookedValueFils: perGuestFils === null ? null : bookedGuests * perGuestFils,
        eventsFils: events.get(d.date) ?? 0,
      }
    }),
    perGuestFils,
    lastWeek,
    missBp: averageMiss(lastWeek),
  }
}

/** Fewer counted guests than this say nothing about what one spends. */
const NEEDED_GUESTS = 50

/** From bills that say how many sat down, so that a bill without guests does not make one look rich. */
async function spendPerGuest(ctx: Ctx, scope: Scope): Promise<number | null> {
  const { rows } = await sql<{ net: string | null; guests: string | null }>`
    select sum(s.net_fils) as net, sum(s.covers) as guests from insights.sale s
    where ${within(scope, 's')} and s.covers > 0 and s.order_id is not null`.execute(ctx.tx)
  const guests = Number(rows[0]?.guests ?? 0)
  return guests >= NEEDED_GUESTS ? Math.round(Number(rows[0]?.net ?? 0) / guests) : null
}
