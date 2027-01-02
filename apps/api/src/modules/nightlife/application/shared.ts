import { NightSettings } from '@mubinflow/contracts'
import { businessDay } from '@mubinflow/core'
import { doorAge, type NightEmirate } from '@mubinflow/uae-rules'
import type { Selectable } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import type { DB } from '../../../platform/db-types.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { getBranch } from '../../identity/index.ts'
import { addLines, openOrder, orderView } from '../../ordering/index.ts'

export const SETTINGS_KEY = 'nightlife.settings'

export const readSettings = (ctx: Ctx) => ctx.setting(SETTINGS_KEY, NightSettings, NightSettings.parse({}))

/** The trading day of a moment: a night that ends at 3 a.m. belongs to the day it started. */
export async function tradingDay(ctx: Ctx, at: Date = ctx.now): Promise<string> {
  return businessDay(at, (await getBranch(ctx, ctx.branch)).closingHour)
}

/** The youngest guest who may come in, or null where no alcohol is served. */
export async function minimumAge(ctx: Ctx, day: string): Promise<number | null> {
  const branch = await getBranch(ctx, ctx.branch)
  if (branch.emirate === 'SHJ' || !branch.alcoholLicensed) return null
  const { rakAge18 } = await readSettings(ctx)
  return doorAge(branch.emirate as NightEmirate, day, rakAge18)
}

export type EventRow = Selectable<DB['nightlife.event']>

export async function eventRow(ctx: Ctx, id: string, lock = false): Promise<EventRow> {
  let query = ctx.tx
    .selectFrom('nightlife.event')
    .selectAll()
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
  if (lock) query = query.forUpdate()
  const row = await query.executeTakeFirst()
  if (!row) throw notFound('Event')
  return row
}

/** The published night of the current trading day. */
export async function tonight(ctx: Ctx): Promise<EventRow | undefined> {
  return ctx.tx
    .selectFrom('nightlife.event')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('businessDate', '=', await tradingDay(ctx))
    .where('status', '=', 'published')
    .orderBy('doorsAt')
    .executeTakeFirst()
}

/** The bill that takes money now: the one holding what nobody split off. */
export const openCheckOf = (view: Awaited<ReturnType<typeof orderView>>) =>
  view.checks.find((c) => c.status === 'open' && c.rest) ?? view.checks.find((c) => c.status === 'open')

/**
 * Sells something that has its price given at the door or at the table, such as a cover charge or a minimum
 * spend shortfall, as an open-price dish on an order.
 */
export async function addOpenPrice(
  ctx: Ctx,
  orderId: string,
  menuItemId: string,
  units: number,
  unitFils: number,
): Promise<void> {
  await addLines(ctx, orderId, {
    lines: [
      {
        menuItemId,
        qty: units * 1000,
        options: [],
        openPriceFils: unitFils,
        seat: null,
        course: 0,
        note: null,
        confirmAllergy: false,
      },
    ],
    send: true,
    confirmAllergy: false,
    holdCourses: [],
    rush: false,
  })
}

/** A new bill with one such line, ready to be paid on the till. */
export async function openBill(
  ctx: Ctx,
  name: string,
  units: number,
  unitFils: number,
): Promise<{ orderId: string; checkId: string; amountFils: number }> {
  const { entryItemId } = await readSettings(ctx)
  if (!entryItemId) throw invalid('no_entry_item', 'Choose the menu item for entry charges first')
  const { order } = await openOrder(ctx, { channel: 'counter', customerName: name })
  await addOpenPrice(ctx, order.id, entryItemId, units, unitFils)
  const view = await orderView(ctx, order.id)
  const check = openCheckOf(view)
  if (!check) throw conflict('check_changed', 'The bill was split again. Look at it once more')
  return { orderId: order.id, checkId: check.id, amountFils: view.totals.totalFils }
}

const NIGHT_VENUES = new Set(['bar', 'nightclub', 'lounge', 'shisha'])

/** Whether this branch is the kind whose nights are kept. */
export const isNightVenue = async (ctx: Ctx) =>
  (await getBranch(ctx, ctx.branch)).venueTypes.some((v) => NIGHT_VENUES.has(v))
