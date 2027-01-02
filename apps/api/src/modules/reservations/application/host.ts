import type { HostDay, ReservationReport, ReservationSource } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import { blockedGuests } from '../../guests/index.ts'
import { bookingMoney } from '../../payments/index.ts'
import { type Row, toReservation } from '../infrastructure/mapping.ts'
import { holdings, today } from './floor.ts'
import { loadRules } from './rules.ts'

async function withMoney(ctx: Ctx, rows: Row[]) {
  // Money paid stays in sight also when the booking moved to a table that asks for none.
  const paid = await bookingMoney(
    ctx,
    rows.map((r) => r.id),
  )
  const blocked = await blockedGuests(
    ctx,
    rows.flatMap((r) => (r.guestId ? [r.guestId] : [])),
  )
  return rows.map((r) =>
    toReservation(r, {
      depositPaidFils: paid.get(r.id),
      blocked: r.guestId !== null && blocked.has(r.guestId),
    }),
  )
}

export async function hostDay(ctx: Ctx, date?: string): Promise<HostDay> {
  const current = await today(ctx)
  const day = date ?? current
  const rows = await ctx.tx
    .selectFrom('reservations.reservation')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('businessDay', '=', day)
    .orderBy('startsAt')
    .orderBy('id')
    .execute()
  const now = ctx.now.getTime()
  const occupied: HostDay['occupied'] = []
  if (day === current) {
    const seated = new Set(rows.filter((r) => r.status === 'seated').map((r) => r.id))
    for (const h of await holdings(ctx, now, now)) {
      // Booked parties that are not here yet do not occupy a table.
      if (h.hold || (h.reservationId && !seated.has(h.reservationId))) continue
      for (const tableId of h.tableIds) {
        occupied.push({ tableId, freeAt: new Date(h.end).toISOString(), reservationId: h.reservationId })
      }
    }
  }
  return {
    date: day,
    today: current,
    now: ctx.now.toISOString(),
    graceMinutes: (await loadRules(ctx)).graceMinutes,
    reservations: await withMoney(ctx, rows),
    occupied,
  }
}

const CAME = ['arrived', 'seated', 'left']

export async function report(ctx: Ctx, range: { from: string; to: string }): Promise<ReservationReport> {
  if (range.to < range.from) throw invalid('date_order', 'The last day comes before the first')
  const rows = await ctx.tx
    .selectFrom('reservations.reservation')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('businessDay', '>=', range.from)
    .where('businessDay', '<=', range.to)
    .orderBy('startsAt')
    .orderBy('id')
    .limit(20_000)
    .execute()
  const reservations = await withMoney(ctx, rows)
  // People still waiting for a table have not booked anything yet.
  const sum = (list: typeof reservations) => ({
    bookings: list.filter((r) => r.status !== 'waiting' && r.status !== 'ready').length,
    covers: list
      .filter((r) => r.status === 'booked' || CAME.includes(r.status))
      .reduce((total, r) => total + r.partySize, 0),
    noShows: list.filter((r) => r.status === 'no_show').length,
    cancelled: list.filter((r) => r.status === 'cancelled').length,
  })
  const booked = reservations.filter((r) => r.source !== 'walk_in')
  const noShows = booked.filter((r) => r.status === 'no_show').length
  const expected = noShows + booked.filter((r) => CAME.includes(r.status)).length
  // One line for each way of booking, and one for each booking site among the partners.
  const from = Map.groupBy(reservations, (r) => JSON.stringify([r.source, r.channelName]))
  const turns = reservations.flatMap((r) =>
    r.status === 'left' && r.seatedAt && r.leftAt ? [Date.parse(r.leftAt) - Date.parse(r.seatedAt)] : [],
  )
  return {
    total: sum(reservations),
    averageTurnMinutes: turns.length
      ? Math.round(turns.reduce((a, b) => a + b, 0) / turns.length / 60_000)
      : null,
    noShowRateBp: expected ? Math.round((noShows * 10_000) / expected) : 0,
    bySource: [...from.keys()].sort().map((key) => {
      const list = from.get(key) ?? []
      const [first] = list
      return { source: first?.source as ReservationSource, channel: first?.channelName ?? null, ...sum(list) }
    }),
    reservations,
  }
}
