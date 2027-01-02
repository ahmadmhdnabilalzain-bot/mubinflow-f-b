import type { BodyOf, reservationsApi } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid } from '../../../platform/errors.ts'
import { runsThisBranch } from '../../../platform/responsibility.ts'
import { availability, lockBook } from './booking.ts'
import { today } from './floor.ts'
import { loadRules } from './rules.ts'

const MINUTE = 60_000
/** Waiting for one day: more than this and the list is not a list any more. */
const MOST = 200
/** Openings one number may ask for. */
const MOST_PER_PHONE = 3

/** The times of a day that are full for a party, and still far enough ahead to be booked. */
export async function fullTimes(ctx: Ctx, date: string, party: number) {
  const rules = await loadRules(ctx)
  if (!rules.online || !rules.tellWhenFree) return []
  const earliest = ctx.now.getTime() + rules.noticeMinutes * MINUTE
  const slots = await availability(ctx, { date, partySize: party })
  return slots.filter((s) => !s.free && Date.parse(s.at) >= earliest).map(({ time, at }) => ({ time, at }))
}

export async function want(ctx: Ctx, input: BodyOf<typeof reservationsApi.onlineWant>) {
  await lockBook(ctx)
  if (!(await fullTimes(ctx, input.date, input.partySize)).some((s) => s.time === input.time)) {
    // It freed up while they typed, or the venue does not take such requests.
    throw conflict('not_full', 'That time can be booked now, or is not offered')
  }
  const waiting = await ctx.tx
    .selectFrom('reservations.wanted')
    .select(['phone', 'wantedTime'])
    .where('branchId', '=', ctx.branch)
    .where('businessDay', '=', input.date)
    .where('toldAt', 'is', null)
    .execute()
  const mine = waiting.filter((w) => w.phone === input.phone)
  // Asked twice is asked once.
  if (mine.some((w) => w.wantedTime === input.time)) return { ok: true as const }
  if (waiting.length >= MOST || mine.length >= MOST_PER_PHONE) {
    throw invalid('too_many_wanted', 'No more requests can be taken for this day')
  }
  await ctx.tx
    .insertInto('reservations.wanted')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      businessDay: input.date,
      wantedTime: input.time,
      partySize: input.partySize,
      name: input.name,
      phone: input.phone,
      language: input.language,
    })
    .execute()
  return { ok: true as const }
}

/**
 * A table came free: everyone waiting for a time that can now be booked is told, once. Who books first has it, by the
 * same rules and payment as anybody.
 */
export async function offerFreed(ctx: Ctx, day: string): Promise<void> {
  if (!ctx.branchId || !(await runsThisBranch(ctx)) || day < (await today(ctx))) return
  const rules = await loadRules(ctx)
  if (!rules.online || !rules.tellWhenFree) return
  await lockBook(ctx)
  const waiting = await ctx.tx
    .selectFrom('reservations.wanted')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('businessDay', '=', day)
    .where('toldAt', 'is', null)
    .orderBy('createdAt')
    .orderBy('id')
    .execute()
  const earliest = ctx.now.getTime() + rules.noticeMinutes * MINUTE
  for (const w of waiting) {
    const slot = (await availability(ctx, { date: day, partySize: w.partySize })).find(
      (s) => s.time === w.wantedTime,
    )
    if (!slot?.free || Date.parse(slot.at) < earliest) continue
    await ctx.tx
      .updateTable('reservations.wanted')
      .set({ toldAt: ctx.now.toISOString() })
      .where('id', '=', w.id)
      .execute()
    const query = new URLSearchParams({ date: day, time: w.wantedTime, party: String(w.partySize) })
    await ctx.emit('reservations.table_free', {
      wantedId: w.id,
      name: w.name,
      phone: w.phone,
      language: w.language as 'en' | 'ar',
      at: slot.at,
      partySize: w.partySize,
      link: `${ctx.services.guestUrl()}/book/${ctx.branch}?${query}`,
    })
  }
}
