import type { Ctx } from '../../../platform/context.ts'
import { conflict } from '../../../platform/errors.ts'
import { followsCloud, runsThisBranch } from '../../../platform/responsibility.ts'
import { venuesSeen } from '../../sync/index.ts'
import { toEvent } from '../infrastructure/mapping.ts'
import { getRow, lockBook, setStatus } from './booking.ts'
import { loadRules } from './rules.ts'

/**
 * Online bookings while the venue's own server is silent. The cloud does not know what the venue has written down since,
 * so a booking for soon is a request: the table is held, and somebody says yes or no by a time the guest is told. Who
 * says yes: staff, or the venue's server itself once the line is back and a table is really free.
 */

const MINUTE = 60_000
/** Later arrivals are confirmed at once: the venue hears of them long before. */
const SOON_MS = 24 * 60 * MINUTE

export const DECLINED = 'Could not be confirmed'

/** Whether the server that keeps this branch's book has not been heard from for longer than the venue allows. */
export async function venueSilent(ctx: Ctx): Promise<boolean> {
  if (await followsCloud(ctx.services, ctx.tx)) return false
  const branch = await ctx.tx
    .selectFrom('identity.branch')
    .select('runMode')
    .where('id', '=', ctx.branch)
    .executeTakeFirst()
  if (branch?.runMode !== 'venue') return false
  const seen = (await venuesSeen(ctx)).find((v) => v.branchId === ctx.branch)
  const { cutOffMinutes } = await loadRules(ctx)
  return !seen || ctx.now.getTime() - Date.parse(seen.lastSeenAt) > cutOffMinutes * MINUTE
}

/** How a booking made online right now is to be taken. */
export async function onlineTerms(
  ctx: Ctx,
  startsAt: number,
): Promise<{ confirmBy?: string; blind: boolean }> {
  if (startsAt - ctx.now.getTime() > SOON_MS || !(await venueSilent(ctx))) return { blind: false }
  const rules = await loadRules(ctx)
  if (rules.whenCutOff === 'confirm') return { blind: true }
  const by = Math.min(ctx.now.getTime() + rules.answerMinutes * MINUTE, startsAt)
  return { blind: false, confirmBy: new Date(by).toISOString() }
}

async function confirm(ctx: Ctx, id: string, blind: boolean): Promise<void> {
  const rules = await loadRules(ctx)
  const row = await getRow(ctx, id)
  const after = await ctx.tx
    .updateTable('reservations.reservation')
    .set({
      confirmBy: null,
      blind,
      // Money is asked for from the moment there is something to pay for.
      ...(row.depositFils > 0
        ? { payBy: new Date(ctx.now.getTime() + rules.holdMinutes * MINUTE).toISOString() }
        : {}),
    })
    .where('id', '=', id)
    .returningAll()
    .executeTakeFirstOrThrow()
  // The usual confirmation goes out only now.
  await ctx.emit('reservations.booked', toEvent(after))
  await ctx.live('reservations', { id })
}

async function decline(ctx: Ctx, id: string): Promise<void> {
  await ctx.tx
    .updateTable('reservations.reservation')
    .set({ confirmBy: null, declined: true })
    .where('id', '=', id)
    .execute()
  await setStatus(ctx, id, { action: 'cancel', reason: DECLINED, waiveFee: true })
}

/** Staff say yes or no to a request. */
export async function confirmRequest(ctx: Ctx, id: string, yes: boolean) {
  await lockBook(ctx)
  const row = await getRow(ctx, id)
  if (row.status !== 'booked' || !row.confirmBy) {
    throw conflict('not_a_request', 'This booking has been answered already')
  }
  if (yes) await confirm(ctx, id, await venueSilent(ctx))
  else await decline(ctx, id)
  return { ok: true as const }
}

/** Runs in the cloud, where the requests were made: what nobody answered in time is given up, and the guest told. */
export async function lapseRequests(ctx: Ctx): Promise<void> {
  const due = await ctx.tx
    .selectFrom('reservations.reservation')
    .select(['id', 'branchId'])
    .where('status', '=', 'booked')
    .where('confirmBy', '<=', ctx.now.toISOString())
    .orderBy('branchId')
    .orderBy('id')
    .execute()
  for (const { id, branchId } of due) await decline(ctx.inBranch(branchId), id)
}

/**
 * On the venue's own server, when requests arrive with the line: its book is the true one. A request that still has a
 * table is confirmed; `settleArrival` has already moved it off a table given away here, or marked it overbooked.
 */
export async function settleRequest(ctx: Ctx, id: string): Promise<void> {
  if (!(await runsThisBranch(ctx))) return
  await lockBook(ctx)
  const row = await getRow(ctx, id)
  if (row.status !== 'booked' || !row.confirmBy) return
  if (row.tableIds.length === 0) await decline(ctx, id)
  else await confirm(ctx, id, false)
}
