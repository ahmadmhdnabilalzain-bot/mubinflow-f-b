import type { BookingRules } from '@mubinflow/contracts'
import { businessDay } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { followsCloud } from '../../../platform/responsibility.ts'
import { getFloorPlan } from '../../floor/index.ts'
import { getBranch } from '../../identity/index.ts'
import { bookingMoney } from '../../payments/index.ts'
import {
  type Busy,
  minutesOf,
  minutesOnDay,
  slotsOn,
  stayMinutes,
  type TableSpec,
} from '../domain/availability.ts'
import { HOLDING } from '../domain/status.ts'
import type { Row } from '../infrastructure/mapping.ts'
import { loadRules } from './rules.ts'

const MINUTE = 60_000
/** A party still sitting past its time is expected to need at least this much longer. */
const OVERDUE_MINUTES = 10
/** An order nobody closed stops blocking its table after this long. */
const ORDER_FORGOTTEN_HOURS = 12

export async function tables(ctx: Ctx): Promise<TableSpec[]> {
  const plan = await getFloorPlan(ctx)
  const quiet = new Set(plan.areas.filter((a) => a.noise === 'quiet').map((a) => a.id))
  return plan.tables.map((t) => ({
    ...t,
    stepFree: t.features.includes('accessible'),
    quiet: quiet.has(t.areaId),
  }))
}

export async function today(ctx: Ctx): Promise<string> {
  return businessDay(ctx.now, (await getBranch(ctx)).closingHour)
}

/** The moment of a date and time. A time before the closing hour belongs to the night of that date. */
export async function minutesFor(ctx: Ctx, rules: BookingRules, date: string, time: string): Promise<number> {
  if (slotsOn(rules, date).some((s) => s.time === time)) return minutesOnDay(rules, date, time)
  const minutes = minutesOf(time)
  return minutes < (await getBranch(ctx)).closingHour * 60 ? minutes + 24 * 60 : minutes
}

export interface Holding extends Busy {
  reservationId: string | null
  party: number
  /** Held for a guest who is still deciding: nobody sits there. */
  hold?: boolean
}

/**
 * A booking made on the page that was not paid in time. Only the cloud, where online money arrives, may say so: a venue
 * server keeps the table until it hears that the booking was let go.
 */
async function lapsed(ctx: Ctx, rows: Row[]): Promise<Set<string>> {
  const due = rows.filter((r) => r.status === 'booked' && r.payBy && Date.parse(r.payBy) <= ctx.now.getTime())
  if (due.length === 0 || (await followsCloud(ctx.services, ctx.tx))) return new Set()
  const paid = await bookingMoney(
    ctx,
    due.map((r) => r.id),
  )
  return new Set(due.filter((r) => (paid.get(r.id) ?? 0) < Number(r.depositFils)).map((r) => r.id))
}

/** The tables held for a moment by pages on which a guest is still deciding. */
async function heldNow(ctx: Ctx, from: number, to: number, holdKey?: string): Promise<Holding[]> {
  const rows = await ctx.tx
    .selectFrom('reservations.hold')
    .select(['tableIds', 'startsAt', 'durationMinutes', 'partySize', 'key'])
    .where('branchId', '=', ctx.branch)
    .where('expiresAt', '>', ctx.now.toISOString())
    .where('startsAt', '>', new Date(from - 24 * 60 * MINUTE).toISOString())
    .where('startsAt', '<', new Date(to + 24 * 60 * MINUTE).toISOString())
    .execute()
  return rows
    .filter((r) => r.key !== holdKey)
    .map((r) => {
      const start = Date.parse(r.startsAt)
      return {
        tableIds: r.tableIds,
        start,
        end: start + r.durationMinutes * MINUTE,
        reservationId: null,
        party: r.partySize,
        hold: true,
      }
    })
}

/**
 * Who holds which table, from `from` to `to`: reservations, seated parties, open orders and the holds of guests who
 * are deciding. `holdKey` is the asker's own hold, which does not stand in their way.
 */
export async function holdings(
  ctx: Ctx,
  from: number,
  to: number,
  ignore?: string,
  holdKey?: string,
): Promise<Holding[]> {
  const rows = await ctx.tx
    .selectFrom('reservations.reservation')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('status', 'in', HOLDING)
    .where('startsAt', '>', new Date(from - 24 * 60 * MINUTE).toISOString())
    .where('startsAt', '<', new Date(to + 24 * 60 * MINUTE).toISOString())
    .execute()
  const now = ctx.now.getTime()
  const gone = await lapsed(ctx, rows)
  const list: Holding[] = rows
    .filter((r) => r.id !== ignore && !gone.has(r.id))
    .map((r) => ({ ...span(r, now), reservationId: r.id }))
  list.push(...(await heldNow(ctx, from, to, holdKey)))

  const orders = await ctx.tx
    .selectFrom('reservations.occupancy')
    .select(['orderId', 'tableIds', 'covers', 'openedAt'])
    .where('branchId', '=', ctx.branch)
    .where('closedAt', 'is', null)
    .where('openedAt', '>', new Date(now - ORDER_FORGOTTEN_HOURS * 60 * MINUTE).toISOString())
    .execute()
  // An order of a party on the list is already counted with that party.
  const known = new Set(rows.map((r) => r.orderId))
  const seated = new Set(rows.filter((r) => r.status === 'seated').flatMap((r) => r.tableIds))
  const rules = orders.length ? await loadRules(ctx) : null
  for (const order of orders) {
    if (!rules || known.has(order.orderId)) continue
    const free = order.tableIds.filter((id) => !seated.has(id))
    if (free.length === 0) continue
    const start = Date.parse(order.openedAt)
    const end = start + stayMinutes(rules, order.covers ?? 2) * MINUTE
    list.push({
      tableIds: free,
      start,
      end: Math.max(end, now + OVERDUE_MINUTES * MINUTE),
      reservationId: null,
      party: 0,
    })
  }
  return list
}

function span(r: Row, now: number) {
  // A party told its table is ready holds it from this moment.
  const start = r.status === 'ready' ? now : Date.parse(r.seatedAt ?? r.startsAt)
  let end = start + r.durationMinutes * MINUTE
  if (r.status === 'seated') end = Math.max(end, now + OVERDUE_MINUTES * MINUTE)
  return { tableIds: r.tableIds, start, end, party: r.partySize }
}

/** Who is expected in this branch from one business day to another: when they come and how many. */
export async function bookedParties(ctx: Ctx, from: string, to: string) {
  return ctx.tx
    .selectFrom('reservations.reservation')
    .select(['businessDay', 'startsAt', 'partySize'])
    .where('branchId', '=', ctx.branch)
    .where('businessDay', '>=', from)
    .where('businessDay', '<=', to)
    .where('status', 'in', ['booked', 'arrived', 'seated'])
    .execute()
}

/** Guests booked in this branch by business day, past days included. Cancellations and no-shows are left out. */
export async function guestsByDay(ctx: Ctx, from: string, to: string): Promise<Map<string, number>> {
  const rows = await ctx.tx
    .selectFrom('reservations.reservation')
    .select((eb) => ['businessDay', eb.fn.sum<string>('partySize').as('guests')])
    .where('branchId', '=', ctx.branch)
    .where('businessDay', '>=', from)
    .where('businessDay', '<=', to)
    .where('status', 'in', ['booked', 'arrived', 'seated', 'left'])
    .groupBy('businessDay')
    .execute()
  return new Map(rows.map((r) => [r.businessDay, Number(r.guests)]))
}

/** Parties that waited for a table and left without one, from one business day to another. */
export async function turnedAway(ctx: Ctx, from: string, to: string) {
  const row = await ctx.tx
    .selectFrom('reservations.reservation')
    .select((eb) => [eb.fn.countAll<string>().as('parties'), eb.fn.sum<string>('partySize').as('guests')])
    .where('branchId', '=', ctx.branch)
    .where('businessDay', '>=', from)
    .where('businessDay', '<=', to)
    .where('source', '=', 'walk_in')
    .where('status', 'in', ['cancelled', 'no_show'])
    .where('seatedAt', 'is', null)
    .executeTakeFirstOrThrow()
  return { parties: Number(row.parties), guests: Number(row.guests ?? 0) }
}
