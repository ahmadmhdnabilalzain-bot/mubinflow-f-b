import { type BodyOf, type peopleApi, type RotaSuggestion, SuggestSettings } from '@mubinflow/contracts'
import { addDays, localDate, UAE_OFFSET_MINUTES } from '@mubinflow/core'
import { labourRules } from '@mubinflow/uae-rules'
import type { Ctx } from '../../../platform/context.ts'
import { notFound } from '../../../platform/errors.ts'
import { getBranch } from '../../identity/index.ts'
import { bookedParties } from '../../reservations/index.ts'
import { expectedLoad, type PastSale } from '../domain/load.ts'
import { suggestShifts } from '../domain/suggest.ts'
import { datesBetween, overlap, span, weekStart } from '../domain/time.ts'
import { allStaff, approvedLeave, calendar } from './common.ts'

const HISTORY_WEEKS = 4

/** The last four times this weekday has passed. */
function historyOf(date: string, today: string): string[] {
  let back = date
  while (back >= today) back = addDays(back, -7)
  return [...Array(HISTORY_WEEKS).keys()].map((i) => addDays(back, -7 * i))
}

export async function suggest(
  ctx: Ctx,
  input: BodyOf<typeof peopleApi.suggestRota>,
): Promise<RotaSuggestion> {
  const key = 'people.rota_suggestion'
  const settings = input.settings ?? (await ctx.setting(key, SuggestSettings, SuggestSettings.parse({})))
  if (input.settings) await ctx.saveSetting(key, input.settings, ctx.branch)
  const branch = await getBranch(ctx)
  const week = weekStart(input.week)
  const today = localDate(ctx.now)
  const days = datesBetween(week, addDays(week, 6)).filter((d) => d >= today)
  const history = new Map(days.map((d) => [d, historyOf(d, today)]))
  const wanted = [...new Set([...history.values()].flat())]
  const sales: PastSale[] = wanted.length
    ? (
        await ctx.tx
          .selectFrom('people.sale')
          .select(['businessDay', 'localHour', 'covers'])
          .where('branchId', '=', ctx.branch)
          .where('businessDay', 'in', wanted)
          // A credit note takes money back; the guests were still there.
          .whereRef('sourceId', '=', 'invoiceId')
          .where('localHour', 'is not', null)
          .execute()
      ).map((s) => ({ day: s.businessDay, hour: s.localHour as number, covers: s.covers }))
    : []
  const bookings = days.length ? await bookedParties(ctx, days[0] as string, days.at(-1) as string) : []
  const minutesOn = (day: string, at: string) =>
    Math.round((Date.parse(at) - Date.parse(`${day}T00:00:00Z`)) / 60_000) + UAE_OFFSET_MINUTES
  const loads = days.map((date) => ({
    date,
    load: expectedLoad(
      sales,
      history.get(date) ?? [],
      bookings
        .filter((b) => b.businessDay === date)
        .map((b) => ({ minutes: minutesOn(date, b.startsAt), party: b.partySize })),
      branch.closingHour,
    ),
  }))

  const everyone = await allStaff(ctx)
  const staff = everyone.filter((s) => s.branchIds.includes(ctx.branch))
  const cards = await ctx.tx
    .selectFrom('people.document')
    .select(['staffId', 'expiresOn'])
    .where('kind', '=', 'health_card')
    .where('removedAt', 'is', null)
    .where('expiresOn', 'is not', null)
    .orderBy('expiresOn')
    .execute()
  // Shifts in other branches count too: one person has one week.
  const planned = (
    await ctx.tx
      .selectFrom('people.shift')
      .select(['staffId', 'branchId', 'day', 'startTime', 'endTime', 'breakMinutes', 'job'])
      .where('day', '>=', addDays(week, -20))
      .where('day', '<=', addDays(week, 13))
      .execute()
  ).map((s) => ({
    staffId: s.staffId,
    branchId: s.branchId,
    day: s.day,
    from: s.startTime,
    to: s.endTime,
    breakMinutes: s.breakMinutes,
    job: s.job,
  }))
  const needs = await ctx.tx
    .selectFrom('people.need')
    .select(['weekday', 'fromHour as from', 'toHour as to', 'job', 'count'])
    .where('branchId', '=', ctx.branch)
    .execute()
  const leave = await approvedLeave(ctx)
  const cal = await calendar(ctx, addDays(week, -6), addDays(week, 6))
  const shifts = suggestShifts({
    week,
    days: loads,
    needs,
    follow: [
      { job: 'waiter', guestsPerPerson: settings.guestsPerWaiter },
      { job: 'cook', guestsPerPerson: settings.guestsPerCook },
    ],
    staff: staff.map((s) => ({
      id: s.id,
      job: s.job,
      startDate: s.startDate,
      endDate: s.endDate,
      restDay: s.restDay,
      dailyHours: s.dailyHours,
      weeklyHours: s.weeklyHours,
      birthDate: s.birthDate,
      outdoor: s.outdoor,
      healthCardExpiresOn: cards.findLast((c) => c.staffId === s.id)?.expiresOn ?? null,
    })),
    // Other branches' shifts take up a person's time but do not fill this branch's hours.
    planned: planned.map((s) => (s.branchId === ctx.branch ? s : { ...s, job: 'elsewhere' })),
    rules: labourRules(week),
    isRamadan: cal.isRamadan,
    onLeave: (id, day) => leave.some((l) => l.staffId === id && l.from <= day && l.to >= day),
    alcoholBranch: branch.alcoholLicensed,
    abuDhabi: branch.emirate === 'AUH',
  })
  return {
    settings,
    shifts,
    days: loads.map(({ date, load }) => ({
      date,
      peakGuests: Math.max(0, ...load.values()),
      bookedGuests: bookings.filter((b) => b.businessDay === date).reduce((sum, b) => sum + b.partySize, 0),
    })),
    historyWeeks: Math.max(
      0,
      ...loads.map(
        ({ date }) => (history.get(date) ?? []).filter((d) => sales.some((s) => s.day === d)).length,
      ),
    ),
  }
}

/** Plans what a person chose from a proposal. Drafts only: publishing stays a separate step. */
export async function accept(ctx: Ctx, input: BodyOf<typeof peopleApi.acceptSuggestion>) {
  await ctx.lock(`people.rota:${ctx.branch}`)
  const week = weekStart(input.week)
  const end = addDays(week, 6)
  const staff = (await allStaff(ctx)).filter((s) => s.branchIds.includes(ctx.branch))
  const existing = await ctx.tx
    .selectFrom('people.shift')
    .select(['staffId', 'day', 'startTime', 'endTime', 'job', 'branchId'])
    .where('day', '>=', week)
    .where('day', '<=', end)
    .execute()
  const taken = existing.map((s) => ({ ...s, from: s.startTime, to: s.endTime }))
  let added = 0
  for (const shift of input.shifts) {
    if (shift.day < week || shift.day > end || shift.from === shift.to) continue
    if (shift.staffId && !staff.some((s) => s.id === shift.staffId)) throw notFound('Staff member')
    const clash = taken.some((s) =>
      shift.staffId
        ? // Planned meanwhile, here or elsewhere.
          s.staffId === shift.staffId &&
          s.day === shift.day &&
          overlap(span(s.from, s.to), span(shift.from, shift.to)) > 0
        : // The same open shift is not made twice, such as by a second click.
          s.staffId === null &&
          s.branchId === ctx.branch &&
          s.day === shift.day &&
          s.job === shift.job &&
          s.from === shift.from &&
          s.to === shift.to,
    )
    if (clash) continue
    await ctx.tx
      .insertInto('people.shift')
      .values({
        id: ctx.newId(),
        companyId: ctx.companyId,
        branchId: ctx.branch,
        staffId: shift.staffId,
        day: shift.day,
        startTime: shift.from,
        endTime: shift.to,
        breakMinutes: shift.breakMinutes,
        job: shift.job,
      })
      .execute()
    taken.push({ ...shift, branchId: ctx.branch, startTime: shift.from, endTime: shift.to })
    added += 1
  }
  await ctx.audit('people.rota_suggestion_accepted', { details: { week, shifts: added } })
  await ctx.live('people.rota')
  return { added }
}
