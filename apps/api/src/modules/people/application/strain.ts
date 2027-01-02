/**
 * Who has worked too much lately, from the clock, so that a manager can act before the person leaves. The figures are
 * the venue's own: only the three-week limit of the law is checked elsewhere, in the rota and attendance warnings.
 */
import { type Job, StrainLimits, type StrainView } from '@mubinflow/contracts'
import { addDays, localDate } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { workOfDay } from '../domain/attendance.ts'
import { strain, type WorkedStretch } from '../domain/strain.ts'
import { minuteOfDay } from '../domain/time.ts'
import { allStaff, type PunchRow, punches } from './common.ts'

const LIMITS = 'people.strain'
const DAYS = 28
/** The same person is not brought up again sooner than this. */
const QUIET_DAYS = 14

const limitsOf = (ctx: Ctx) => ctx.setting(LIMITS, StrainLimits, StrainLimits.parse({}))

export async function saveStrainLimits(ctx: Ctx, input: StrainLimits) {
  await ctx.saveSetting(LIMITS, input, ctx.branch)
  await ctx.audit('people.strain_limits', { details: { ...input } })
  await ctx.live('people.attendance')
  return { ok: true as const }
}

/** Finished days of each person: one still running, or never closed, says nothing yet. */
function stretches(rows: readonly PunchRow[]): Map<string, WorkedStretch[]> {
  const byDay = new Map<string, PunchRow[]>()
  for (const p of rows) {
    if (p.voided) continue
    const key = `${p.staffId}/${p.day}`
    byDay.set(key, [...(byDay.get(key) ?? []), p])
  }
  const out = new Map<string, WorkedStretch[]>()
  for (const list of byDay.values()) {
    const first = list[0] as PunchRow
    const work = workOfDay(first.day, list)
    const last = list.findLast((p) => p.kind === 'out')
    if (work.incomplete || work.firstIn === null || !last) continue
    const days = out.get(first.staffId) ?? []
    days.push({
      day: first.day,
      fromMinute: work.firstIn,
      toMinute: minuteOfDay(first.day, last.at),
      workedMinutes: work.workedMinutes,
    })
    out.set(first.staffId, days)
  }
  return out
}

export async function strainView(ctx: Ctx): Promise<StrainView> {
  const limits = await limitsOf(ctx)
  const today = localDate(ctx.now)
  const staff = (await allStaff(ctx)).filter((s) => !s.endDate && s.branchIds.includes(ctx.branch))
  // All of a person's work counts, wherever it was: tiredness does not stop at a branch's door.
  const worked = stretches(await punches(ctx, { from: addDays(today, -DAYS), to: today }))
  const people = staff
    .map((s) => ({
      staff: { id: s.id, name: s.name, nameAr: s.nameAr, job: s.job as Job },
      ...strain(worked.get(s.id) ?? [], limits),
    }))
    .filter((p) => p.flags.length > 0)
    .sort((a, b) => b.flags.length - a.flags.length || a.staff.name.localeCompare(b.staff.name))
  return { limits, people }
}

/** Daily: tells the branch's managers about somebody once, and again only after a fortnight. */
export async function warnStrain(ctx: Ctx): Promise<void> {
  const { people } = await strainView(ctx)
  const fortnight = Math.floor(ctx.now.getTime() / (QUIET_DAYS * 86_400_000))
  for (const p of people) {
    await ctx.notify({
      kind: 'people.too_much',
      severity: 'warning',
      permission: 'people.manage_attendance',
      params: { name: p.staff.name },
      link: '/team/attendance',
      dedupeKey: `too_much:${ctx.branch}:${p.staff.id}:${fortnight}`,
    })
  }
}
