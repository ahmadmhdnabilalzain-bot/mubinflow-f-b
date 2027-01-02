import { type IftarBoard, IftarSettings, type IftarSetup, type KitchenState } from '@mubinflow/contracts'
import { addDays, localDate, localTime, type Point } from '@mubinflow/core'
import { RAMADAN_AND_EID } from '@mubinflow/uae-rules'
import type { Ctx } from '../../../platform/context.ts'
import { runsThisBranch } from '../../../platform/responsibility.ts'
import { getBranch } from '../../identity/index.ts'
import { EMIRATE_CENTRES, iftarState, maghribOf, readyBy, releaseAtFor } from '../domain/iftar.ts'
import { shopLocation } from './guest/shop.ts'
import { readSettings } from './settings.ts'
import { tableNames } from './shared.ts'

const KEY = 'ordering.iftar'
const DEFAULTS: IftarSettings = { enabled: false, place: null, runMinutes: 5, official: {} }

export const readIftar = (ctx: Ctx) => ctx.setting(KEY, IftarSettings, DEFAULTS)

async function placeOf(
  ctx: Ctx,
  settings: IftarSettings,
): Promise<{ place: Point; from: IftarSetup['placeFrom'] }> {
  if (settings.place) return { place: settings.place, from: 'typed' }
  const shop = await shopLocation(ctx)
  if (shop) return { place: shop, from: 'shop' }
  const { emirate } = await getBranch(ctx)
  return { place: EMIRATE_CENTRES[emirate], from: 'emirate' }
}

/** Ramadan by estimate, with a day's grace at both ends because the moon decides. */
const inRamadan = (date: string) =>
  RAMADAN_AND_EID.some((s) => date >= addDays(s.validFrom, -2) && date <= s.validTo)

/**
 * Maghrib of the day a moment falls on, if iftar is offered that day: switched on, and either in Ramadan or with an
 * official time typed in (a venue that does iftar on other days).
 */
export async function iftarAt(ctx: Ctx, at: Date): Promise<Date | null> {
  const settings = await readIftar(ctx)
  const date = localDate(at)
  if (!settings.enabled || (!inRamadan(date) && !settings.official[date])) return null
  const { place } = await placeOf(ctx, settings)
  return maghribOf(date, place, settings.official)?.at ?? null
}

/** From the day before the coming Ramadan once it is near, else from today. */
function firstDayShown(today: string): string {
  const next = RAMADAN_AND_EID.find((s) => s.validTo >= today)
  const from = next ? addDays(next.validFrom, -1) : today
  return from > today && from <= addDays(today, 60) ? from : today
}

export async function iftarSetup(ctx: Ctx): Promise<IftarSetup> {
  const settings = await readIftar(ctx)
  const { place, from } = await placeOf(ctx, settings)
  const today = localDate(ctx.now)
  const first = firstDayShown(today)
  // The coming week, to try it out, and the fasting days.
  const dates = new Set([
    ...Array.from({ length: 7 }, (_, i) => addDays(today, i)),
    ...Array.from({ length: 35 }, (_, i) => addDays(first, i)),
  ])
  const days = [...dates].sort().map((date) => {
    const worked = maghribOf(date, place, {})
    return {
      date,
      calculated: worked ? localTime(worked.at) : '00:00',
      official: settings.official[date] ?? null,
    }
  })
  return { settings, placeFrom: from, days }
}

export async function saveIftar(ctx: Ctx, input: IftarSettings): Promise<IftarSetup> {
  // Days long gone are dropped, so that the setting does not grow for years.
  const keepFrom = addDays(localDate(ctx.now), -40)
  const official = Object.fromEntries(Object.entries(input.official).filter(([date]) => date >= keepFrom))
  await ctx.saveSetting(KEY, { ...input, official })
  await ctx.audit('ordering.iftar_saved', {
    entity: 'branch',
    entityId: ctx.branch,
    details: {
      enabled: input.enabled,
      runMinutes: input.runMinutes,
      typedDays: Object.keys(official).length,
    },
  })
  if (await runsThisBranch(ctx)) await retimeIftar(ctx)
  await ctx.live('ordering')
  return iftarSetup(ctx)
}

/**
 * Moves food not yet started to the Maghrib that counts now: a time typed in, or another place, after the guest paid.
 * Run by the server in charge of the branch.
 */
export async function retimeIftar(ctx: Ctx): Promise<void> {
  const waiting = await ctx.tx
    .selectFrom('ordering.ticket as t')
    .innerJoin('ordering.guestOrder as o', 'o.id', 't.orderId')
    .select(['t.id', 't.prepMinutes', 't.releaseAt', 'o.id as orderId', 'o.dueAt'])
    .where('o.branchId', '=', ctx.branch)
    .where('o.atMaghrib', '=', true)
    .where('t.state', '=', 'held')
    // What waits for an ID has no time: a person releases it.
    .where('t.releaseAt', 'is not', null)
    .execute()
  if (waiting.length === 0) return
  const settings = await readIftar(ctx)
  const { place } = await placeOf(ctx, settings)
  const { releaseLeadMinutes } = await readSettings(ctx)
  const moved = new Set<string>()
  for (const ticket of waiting) {
    const due = ticket.dueAt as string
    const maghrib = maghribOf(localDate(new Date(due)), place, settings.official)?.at
    if (!maghrib) continue
    const releaseAt = releaseAtFor(
      readyBy(maghrib, settings.runMinutes),
      ticket.prepMinutes,
      releaseLeadMinutes,
    ).toISOString()
    if (releaseAt === ticket.releaseAt && maghrib.toISOString() === due) continue
    await ctx.tx.updateTable('ordering.ticket').set({ releaseAt }).where('id', '=', ticket.id).execute()
    if (!moved.has(ticket.orderId)) {
      moved.add(ticket.orderId)
      await ctx.tx
        .updateTable('ordering.guestOrder')
        .set({ dueAt: maghrib.toISOString() })
        .where('id', '=', ticket.orderId)
        .execute()
      await ctx.live('ordering', { id: ticket.orderId })
    }
  }
}

/** Today's countdown: every order that is to be on the table as the fast is broken. */
export async function iftarBoard(ctx: Ctx): Promise<IftarBoard> {
  const settings = await readIftar(ctx)
  // The Maghrib being counted down: that of the next order waiting for one, else today's.
  const next = await ctx.tx
    .selectFrom('ordering.guestOrder')
    .select('dueAt')
    .where('branchId', '=', ctx.branch)
    .where('atMaghrib', '=', true)
    .where('status', '<>', 'cancelled')
    .where('practice', '=', false)
    .where('dueAt', '>', new Date(ctx.now.getTime() - 30 * 60_000).toISOString())
    .where('dueAt', '<', new Date(ctx.now.getTime() + 12 * 3_600_000).toISOString())
    .orderBy('dueAt')
    .limit(1)
    .executeTakeFirst()
  const date = localDate(next?.dueAt ? new Date(next.dueAt) : ctx.now)
  const { place } = await placeOf(ctx, settings)
  const maghrib = maghribOf(date, place, settings.official)
  const orders = await ctx.tx
    .selectFrom('ordering.guestOrder')
    .select(['id', 'number', 'customerName'])
    .where('branchId', '=', ctx.branch)
    .where('atMaghrib', '=', true)
    .where('status', '<>', 'cancelled')
    .where('practice', '=', false)
    .where('dueAt', '>=', new Date(Date.parse(`${date}T00:00:00+04:00`)).toISOString())
    .where('dueAt', '<', new Date(Date.parse(`${addDays(date, 1)}T00:00:00+04:00`)).toISOString())
    .orderBy('number')
    .execute()
  const ids = orders.map((o) => o.id)
  const tickets = ids.length
    ? await ctx.tx
        .selectFrom('ordering.ticket')
        .select(['id', 'orderId', 'state', 'releaseAt'])
        .where('orderId', 'in', ids)
        .execute()
    : []
  const lines = tickets.length
    ? await ctx.tx
        .selectFrom('ordering.ticketLine as l')
        .innerJoin('ordering.orderLine as o', 'o.id', 'l.lineId')
        .select(['l.ticketId', 'l.name', 'l.nameAr', 'o.qty'])
        .where(
          'l.ticketId',
          'in',
          tickets.map((t) => t.id),
        )
        .where('l.cancelledAt', 'is', null)
        .orderBy('l.position')
        .execute()
    : []
  const tables = ids.length
    ? await ctx.tx
        .selectFrom('ordering.orderTable')
        .select(['orderId', 'tableId'])
        .where('orderId', 'in', ids)
        .execute()
    : []
  const names = await tableNames(ctx)
  const ticketsOf = Map.groupBy(tickets, (t) => t.orderId)
  const linesOf = Map.groupBy(lines, (l) => l.ticketId)
  return {
    enabled: settings.enabled,
    date,
    maghribAt: maghrib?.at.toISOString() ?? null,
    source: maghrib?.source ?? 'calculated',
    readyBy: maghrib ? readyBy(maghrib.at, settings.runMinutes).toISOString() : null,
    orders: orders.flatMap((order) => {
      const own = ticketsOf.get(order.id) ?? []
      // Not paid yet: nothing is to be made.
      if (own.length === 0) return []
      const tableIds = tables.filter((t) => t.orderId === order.id).map((t) => t.tableId)
      const releases = own.flatMap((t) => (t.state === 'held' && t.releaseAt ? [t.releaseAt] : []))
      return [
        {
          orderId: order.id,
          number: order.number,
          // The booking's name carries the table: "Salem · T4".
          where: names(tableIds).join(' + ') || (order.customerName ?? `#${order.number}`),
          state: iftarState(own.map((t) => t.state as KitchenState)),
          dishes: own.flatMap((t) =>
            (linesOf.get(t.id) ?? []).map((l) => ({ name: l.name, nameAr: l.nameAr, qty: l.qty })),
          ),
          startsAt: releases.sort()[0] ?? null,
          readyTicketIds: own.filter((t) => t.state === 'ready').map((t) => t.id),
        },
      ]
    }),
  }
}
