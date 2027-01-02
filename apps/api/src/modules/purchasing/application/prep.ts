import type { ThawPlan } from '@mubinflow/contracts'
import { addDays, businessDay } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import { getBranch } from '../../identity/index.ts'
import { coversByDay } from '../../ordering/index.ts'
import { guestsByDay } from '../../reservations/index.ts'
import { dailyUse, stockList } from '../../stock/index.ts'
import { planPrep } from '../domain/prep.ts'
import { expectedUse } from '../domain/tonight.ts'
import { buyingSettings } from './orders.ts'
import { calendarOf, eventNeeds } from './tonight.ts'

const HISTORY_DAYS = 70

const todayOf = async (ctx: Ctx) => businessDay(ctx.now, (await getBranch(ctx)).closingHour)

/**
 * What the kitchen takes out of the freezer and makes ahead for a day. The day's use is the very figure the order
 * proposal buys for: the same weekdays before, booked guests, events, holidays and Ramadan.
 */
export async function prepPlan(ctx: Ctx, when: 'today' | 'tomorrow'): Promise<ThawPlan> {
  const today = await todayOf(ctx)
  const day = when === 'today' ? today : addDays(today, 1)
  const since = addDays(today, -HISTORY_DAYS)
  const use = await dailyUse(ctx, since)
  const items = (await stockList(ctx)).filter(
    (s) =>
      s.status === 'active' &&
      use.has(s.id) &&
      (s.storage === 'frozen' || (s.kind === 'prepared' && s.stocked)),
  )
  const covers = await coversByDay(ctx, since)
  const booked = await guestsByDay(ctx, since, day)
  const events = await eventNeeds(ctx, day, day)
  const calendar = await calendarOf(ctx, day, day)
  const { holidayPercent, ramadanPercent } = await buyingSettings(ctx)
  const percent = calendar.holidays.has(day) ? holidayPercent : calendar.isRamadan(day) ? ramadanPercent : 0
  const wanted = items.map((item) => {
    const used = use.get(item.id)
    const usual = expectedUse(day, today, {
      firstUsed: used?.firstUsed ?? null,
      usedOn: used?.usedOn ?? new Map<string, number>(),
      covers,
      booked,
    })
    const eventQty = events.get(day)?.get(item.id) ?? 0
    return {
      item,
      ingredientId: item.id,
      kind: item.kind,
      stocked: item.stocked,
      storage: item.storage,
      baseUnit: item.baseUnit,
      usual,
      eventQty,
      needQty: usual.usualQty + usual.extraQty + eventQty + Math.round((usual.usualQty * percent) / 100),
      haveQty: item.onHandQty - item.blockedQty,
    }
  })
  const ticks = await ctx.tx
    .selectFrom('purchasing.prepTick')
    .select(['ingredientId', 'byName'])
    .where('branchId', '=', ctx.branch)
    .where('day', '=', day)
    .execute()
  const doneBy = new Map(ticks.map((t) => [t.ingredientId, t.byName]))
  return {
    day,
    bookedGuests: booked.get(day) ?? 0,
    holiday: calendar.holidays.get(day) ?? null,
    ramadan: calendar.isRamadan(day),
    lines: planPrep(wanted)
      .map((l) => ({
        ingredientId: l.ingredientId,
        name: l.of.item.name,
        nameAr: l.of.item.nameAr,
        baseUnit: l.of.baseUnit,
        task: l.task,
        qty: l.qty,
        needQty: l.needQty,
        haveQty: l.haveQty,
        short: l.short,
        extraGuests: l.of.usual.extraGuests,
        shelfLifeDays: l.of.item.shelfLifeDays,
        doneBy: doneBy.get(l.ingredientId) ?? null,
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  }
}

export async function tickPrep(
  ctx: Ctx,
  ingredientId: string,
  input: { day: string; done: boolean },
): Promise<{ ok: true }> {
  const today = await todayOf(ctx)
  if (input.day < today || input.day > addDays(today, 1)) {
    throw invalid('prep_day', 'Only today’s and tomorrow’s plan can be ticked')
  }
  if (input.done) {
    await ctx.tx
      .insertInto('purchasing.prepTick')
      .values({
        id: sql<string>`platform.stable_id('purchasing.prep_tick', ${ctx.branch}::text, ${input.day}::text, ${ingredientId}::text)`,
        companyId: ctx.companyId,
        branchId: ctx.branch,
        day: input.day,
        ingredientId,
        byName: ctx.actor.name,
        at: ctx.now.toISOString(),
      })
      .onConflict((c) => c.doNothing())
      .execute()
  } else {
    await ctx.tx
      .deleteFrom('purchasing.prepTick')
      .where('branchId', '=', ctx.branch)
      .where('day', '=', input.day)
      .where('ingredientId', '=', ingredientId)
      .execute()
  }
  await ctx.live('purchasing')
  return { ok: true }
}
