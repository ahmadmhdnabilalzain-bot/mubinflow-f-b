import type {
  AttendanceRow,
  BodyOf,
  ClockState,
  Correction,
  CorrectionInput,
  PunchKind,
  peopleApi,
} from '@mubinflow/contracts'
import { addDays, businessDay, localDate } from '@mubinflow/core'
import { labourRules } from '@mubinflow/uae-rules'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { followsCloud, runsThisBranch } from '../../../platform/responsibility.ts'
import { getBranch, listBranches } from '../../identity/index.ts'
import { allowedNext, distanceMetres, workOfDay } from '../domain/attendance.ts'
import { clockedIssues } from '../domain/hours.ts'
import {
  ageOn,
  datesBetween,
  instant,
  minuteOfDay,
  monthEnd,
  monthStart,
  span,
  toHhmm,
  weekday,
} from '../domain/time.ts'
import { type StaffRow, toPerson } from '../infrastructure/mappers.ts'
import {
  allStaff,
  approvedLeave,
  calendar,
  findStaff,
  myStaff,
  type PunchRow,
  punches,
  refuseOwn,
  requireMe,
} from './common.ts'
import { attendanceSettings } from './settings.ts'

/** A clock-in older than this that was never closed counts as forgotten, not as still working. */
const OPEN_HOURS = 18

const shiftsOf = (ctx: Ctx, from: string, to: string) =>
  ctx.tx
    .selectFrom('people.shift')
    .select(['staffId', 'branchId', 'day', 'startTime', 'endTime', 'publishedAt'])
    .where('day', '>=', from)
    .where('day', '<=', to)
    .orderBy('startTime')
    .execute()

/** The day and punches a person is in the middle of, if any. */
async function openDay(ctx: Ctx, staffId: string) {
  const today = localDate(ctx.now)
  const rows = (await punches(ctx, { from: addDays(today, -2), to: addDays(today, 1), staffId })).filter(
    (p) => !p.voided,
  )
  const last = rows.at(-1)
  if (!last) return null
  const mine = rows.filter((p) => p.day === last.day)
  const work = workOfDay(last.day, mine, ctx.now)
  const startedAt = mine.find((p) => p.kind === 'in')?.at
  const stale = startedAt && ctx.now.getTime() - Date.parse(startedAt) > OPEN_HOURS * 3_600_000
  return work.status === 'out' || stale ? null : { day: last.day, punches: mine, work, since: last.at }
}

/** Whether this server may be missing punches the person made in another of their branches. */
async function mayBeElsewhere(ctx: Ctx, staff: StaffRow): Promise<boolean> {
  const others = staff.branchIds.filter((b) => b !== ctx.branch)
  if (others.length === 0) return false
  if (await followsCloud(ctx.services, ctx.tx)) return true
  return (await listBranches(ctx)).some((b) => others.includes(b.id) && b.runMode !== 'cloud')
}

/** The day a shift that starts now belongs to: the planned shift's day, else today. */
async function dayFor(ctx: Ctx, staffId: string): Promise<string> {
  const today = localDate(ctx.now)
  const planned = (await shiftsOf(ctx, addDays(today, -1), addDays(today, 1))).filter(
    (s) => s.staffId === staffId,
  )
  const near = planned.find((s) => {
    const [from, to] = span(s.startTime, s.endTime)
    const now = minuteOfDay(s.day, ctx.now)
    return now >= from - 180 && now < to
  })
  return near?.day ?? today
}

export async function clockState(ctx: Ctx): Promise<ClockState> {
  const me = await myStaff(ctx)
  const settings = await attendanceSettings(ctx)
  const canClock = ctx.actor.deviceId ? 'device' : settings.phoneAllowed ? 'phone' : 'no'
  if (!me) {
    return {
      staff: null,
      status: 'out',
      since: null,
      workedMinutes: 0,
      breakMinutes: 0,
      canClock,
      todayShift: null,
      elsewhere: false,
    }
  }
  const open = await openDay(ctx, me.id)
  const today = open?.day ?? localDate(ctx.now)
  const done = open
    ? open.work
    : workOfDay(
        today,
        (await punches(ctx, { from: today, to: today, staffId: me.id })).filter((p) => !p.voided),
      )
  const shift = (await shiftsOf(ctx, today, today)).find((s) => s.staffId === me.id && s.publishedAt)
  const elsewhere = !open && (await mayBeElsewhere(ctx, me))
  return {
    elsewhere,
    staff: toPerson(me),
    status: open?.work.status ?? 'out',
    since: open?.since ?? null,
    workedMinutes: done.workedMinutes,
    breakMinutes: done.breakMinutes,
    canClock,
    todayShift: shift ? { from: shift.startTime, to: shift.endTime } : null,
  }
}

export async function clock(ctx: Ctx, input: BodyOf<typeof peopleApi.clock>): Promise<ClockState> {
  const me = await requireMe(ctx)
  await ctx.lock(`people.clock:${me.id}`)
  if (me.branchIds.length > 0 && !me.branchIds.includes(ctx.branch)) {
    throw invalid('not_your_branch', 'You are not set up to work in this branch')
  }
  if (me.endDate && me.endDate < localDate(ctx.now))
    throw invalid('not_employed', 'This staff file has ended')
  let position: { latitude: number; longitude: number } | null = null
  if (!ctx.actor.deviceId) {
    const settings = await attendanceSettings(ctx)
    if (!settings.phoneAllowed || settings.latitude === null || settings.longitude === null) {
      throw invalid('use_device', 'Clock in on a till or tablet of the branch')
    }
    if (!input.location) throw invalid('location_needed', 'Allow your phone to share its location')
    position = input.location
    const away = distanceMetres(
      [position.latitude, position.longitude],
      [settings.latitude, settings.longitude],
    )
    if (away > settings.radiusMetres)
      throw invalid('too_far', 'You are too far from the branch', { metres: away })
  }
  const open = await openDay(ctx, me.id)
  const status = open?.work.status ?? 'out'
  // Someone who started in another branch may finish here, where that clock-in has not arrived.
  const unseen = !open && input.kind !== 'in' && (await mayBeElsewhere(ctx, me))
  if (!unseen && !allowedNext(status).includes(input.kind)) {
    throw conflict('clock_order', 'This was already recorded')
  }
  if (unseen) {
    const last = (
      await punches(ctx, { from: addDays(await today(ctx), -1), to: await today(ctx), staffId: me.id })
    )
      .filter((p) => !p.voided)
      .at(-1)
    // A second tap on the same button.
    if (last?.kind === input.kind && ctx.now.getTime() - Date.parse(last.at) < 5 * 60_000) {
      throw conflict('clock_order', 'This was already recorded')
    }
  }
  // Finishing a day that started elsewhere: after midnight it still belongs to the business day before.
  const day = open?.day ?? (unseen ? await today(ctx) : await dayFor(ctx, me.id))
  await addPunch(ctx, me.id, day, input.kind, ctx.now, ctx.actor.deviceId ? 'device' : 'phone', position)
  await ctx.live('people.attendance')
  return clockState(ctx)
}

function addPunch(
  ctx: Ctx,
  staffId: string,
  day: string,
  kind: PunchKind,
  at: Date,
  source: PunchRow['source'],
  position: { latitude: number; longitude: number } | null,
  more: { branchId?: string; correctionId?: string; voidsId?: string } = {},
) {
  return ctx.tx
    .insertInto('people.punch')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: more.branchId ?? ctx.branch,
      staffId,
      day,
      kind,
      at: at.toISOString(),
      source,
      deviceId: ctx.actor.deviceId,
      latitude: position?.latitude ?? null,
      longitude: position?.longitude ?? null,
      correctionId: more.correctionId ?? null,
      voidsId: more.voidsId ?? null,
    })
    .execute()
}

/** Day rows for some staff: what was planned, what was recorded and what is wrong with it. */
export async function attendanceRows(
  ctx: Ctx,
  staff: StaffRow[],
  from: string,
  to: string,
  branchId: string | null,
  lateAfter: number,
): Promise<AttendanceRow[]> {
  const today = localDate(ctx.now)
  // A day may start in one branch and end in another, so all of a person's punches are read together.
  // Three weeks before the range are read too: the law limits the hours of any three weeks.
  const earlier = addDays(from, -20)
  const read = await punches(ctx, { from: earlier, to })
  const all = read.filter((p) => p.day >= from)
  const cal = await calendar(ctx, earlier, to)
  const minutes = new Map<string, number>()
  const byDay = new Map<string, PunchRow[]>()
  for (const p of read) {
    if (p.voided) continue
    const key = `${p.staffId}/${p.day}`
    byDay.set(key, [...(byDay.get(key) ?? []), p])
  }
  for (const [key, list] of byDay) minutes.set(key, workOfDay(list[0]?.day as string, list).workedMinutes)
  const threeWeeks = (staffId: string, day: string) =>
    datesBetween(addDays(day, -20), day).reduce((sum, d) => sum + (minutes.get(`${staffId}/${d}`) ?? 0), 0)
  // A draft rota commits nobody: only published shifts make someone late or absent.
  const shifts = (await shiftsOf(ctx, from, to)).filter(
    (s) => s.publishedAt && (!branchId || s.branchId === branchId),
  )
  const leave = await approvedLeave(ctx)
  const rows: AttendanceRow[] = []
  for (const day of datesBetween(from, to)) {
    for (const person of staff) {
      const mine = all.filter((p) => p.staffId === person.id && p.day === day)
      const planned = shifts.find((s) => s.staffId === person.id && s.day === day)
      const away = leave.some((l) => l.staffId === person.id && l.from <= day && l.to >= day)
      const here = mine.filter((p) => !branchId || p.branchId === branchId)
      if (here.length === 0 && !planned && !away) continue
      const counted = mine.filter((p) => !p.voided)
      const first = counted.find((p) => p.kind === 'in')
      const live = !!first && ctx.now.getTime() - Date.parse(first.at) < OPEN_HOURS * 3_600_000
      const work = workOfDay(day, counted, live ? ctx.now : undefined)
      const start = planned ? span(planned.startTime, planned.endTime)[0] : null
      const late = start !== null && work.firstIn !== null ? Math.max(0, work.firstIn - start) : 0
      let status: AttendanceRow['status'] = 'ok'
      if (counted.length > 0) {
        if (work.incomplete) status = 'missing_punch'
        else if (work.status !== 'out') status = 'working'
        else if (late > lateAfter) status = 'late'
      } else if (away) status = 'leave'
      else if (start !== null) {
        const passed = day < today || (day === today && minuteOfDay(day, ctx.now) > start + lateAfter)
        status = passed ? 'absent' : 'expected'
      }
      const rules = labourRules(day)
      const ramadan = cal.ramadan(day.slice(0, 4))
      const usual = Math.min(person.dailyHours * 60, rules.dailyMinutes)
      const issues = clockedIssues(work, {
        rules,
        normalMinutes:
          ramadan && day >= ramadan.from && day <= ramadan.to ? usual - rules.ramadanReductionMinutes : usual,
        threeWeekMinutes: threeWeeks(person.id, day),
        age: person.birthDate ? ageOn(person.birthDate, day) : null,
        restDayOrHoliday: weekday(day) === person.restDay || cal.holidays.has(day),
      })
      rows.push({
        ...(issues.length ? { issues } : {}),
        staffId: person.id,
        name: person.name,
        nameAr: person.nameAr,
        day,
        planned: planned ? { from: planned.startTime, to: planned.endTime } : null,
        punches: mine.map((p) => ({
          id: p.id,
          kind: p.kind,
          at: p.at,
          source: p.source,
          replaced: p.voided,
        })),
        workedMinutes: work.workedMinutes,
        breakMinutes: work.breakMinutes,
        lateMinutes: late > lateAfter ? late : 0,
        status,
      })
    }
  }
  return rows
}

/** With a branch, only what was asked about work there: a shared colleague's reasons are that branch's business. */
async function corrections(
  ctx: Ctx,
  staff: StaffRow[],
  from: string,
  to: string,
  branchId?: string,
): Promise<Correction[]> {
  let query = ctx.tx
    .selectFrom('people.correction')
    .selectAll()
    // Waiting ones are always listed, however old.
    .where((eb) =>
      eb.or([eb('status', '=', 'requested'), eb.and([eb('day', '>=', from), eb('day', '<=', to)])]),
    )
    .orderBy('day', 'desc')
  if (branchId) query = query.where('branchId', '=', branchId)
  const rows = await query.execute()
  return rows.flatMap((r) => {
    const person = staff.find((s) => s.id === r.staffId)
    return person
      ? [
          {
            id: r.id,
            staffId: r.staffId,
            name: person.name,
            nameAr: person.nameAr,
            day: r.day,
            from: r.fromTime,
            to: r.toTime,
            breakMinutes: r.breakMinutes,
            reason: r.reason,
            status: r.status as Correction['status'],
          },
        ]
      : []
  })
}

export async function attendance(ctx: Ctx, range: { from: string; to: string }) {
  if (range.to < range.from || datesBetween(range.from, range.to).length > 45) {
    throw invalid('range_too_long', 'Choose at most 45 days')
  }
  const everyone = await allStaff(ctx)
  const here = (await punches(ctx, { ...range, branchId: ctx.branch })).map((p) => p.staffId)
  const staff = everyone.filter((s) => s.branchIds.includes(ctx.branch) || here.includes(s.id))
  const settings = await attendanceSettings(ctx)
  return {
    rows: await attendanceRows(ctx, staff, range.from, range.to, ctx.branch, settings.lateAfterMinutes),
    corrections: await corrections(ctx, staff, range.from, range.to, ctx.branch),
  }
}

export interface StaffToday {
  here: number
  /** Planned for later today and not yet due. */
  expected: number
  /** Due and not clocked in. */
  missing: { name: string; nameAr: string | null; from: string }[]
}

/** Who is at work in this branch right now, from the published rota and the clock. */
export async function staffToday(ctx: Ctx): Promise<StaffToday> {
  const day = await today(ctx)
  const { rows } = await attendance(ctx, { from: day, to: day })
  return {
    here: rows.filter((r) => r.status === 'working').length,
    expected: rows.filter((r) => r.status === 'expected').length,
    missing: rows.flatMap((r) =>
      r.status === 'absent' && r.planned ? [{ name: r.name, nameAr: r.nameAr, from: r.planned.from }] : [],
    ),
  }
}

export async function myHours(ctx: Ctx, month: string) {
  const me = await myStaff(ctx)
  if (!me) return { rows: [], corrections: [] }
  const from = monthStart(month)
  const to = monthEnd(month)
  return {
    rows: await attendanceRows(ctx, [me], from, to, null, 10),
    corrections: await corrections(ctx, [me], from, to),
  }
}

async function addCorrection(
  ctx: Ctx,
  staff: StaffRow,
  branchId: string,
  input: CorrectionInput,
): Promise<string> {
  const [start, end] = span(input.from, input.to)
  if (instant(input.day, end) > ctx.now) throw invalid('not_yet', 'These hours have not happened yet')
  if (input.breakMinutes >= end - start) throw invalid('break_too_long', 'The break is longer than the day')
  const waiting = await ctx.tx
    .selectFrom('people.correction')
    .select('id')
    .where('staffId', '=', staff.id)
    .where('day', '=', input.day)
    .where('status', '=', 'requested')
    .executeTakeFirst()
  if (waiting) throw conflict('correction_open', 'A correction for this day is already waiting')
  const id = ctx.newId()
  await ctx.tx
    .insertInto('people.correction')
    .values({
      id,
      companyId: ctx.companyId,
      branchId,
      staffId: staff.id,
      day: input.day,
      fromTime: input.from,
      toTime: input.to,
      breakMinutes: input.breakMinutes,
      reason: input.reason,
      status: 'requested',
      requestedBy: ctx.actor.id,
    })
    .execute()
  return id
}

/** Cancels the day's punches and records the corrected ones. Both stay on file. */
async function apply(ctx: Ctx, id: string) {
  const c = await ctx.tx
    .selectFrom('people.correction')
    .selectAll()
    .where('id', '=', id)
    .executeTakeFirstOrThrow()
  const before = (await punches(ctx, { from: c.day, to: c.day, staffId: c.staffId })).filter(
    (p) => !p.voided && p.branchId === c.branchId,
  )
  const more = { branchId: c.branchId, correctionId: id }
  for (const punch of before) {
    await addPunch(ctx, c.staffId, c.day, punch.kind, new Date(punch.at), 'correction', null, {
      ...more,
      voidsId: punch.id,
    })
  }
  const [start, end] = span(c.fromTime, c.toTime)
  const add = (kind: PunchKind, minute: number) =>
    addPunch(ctx, c.staffId, c.day, kind, instant(c.day, minute), 'correction', null, more)
  await add('in', start)
  if (c.breakMinutes > 0) {
    const middle = start + Math.floor((end - start - c.breakMinutes) / 2)
    await add('break_start', middle)
    await add('break_end', middle + c.breakMinutes)
  }
  await add('out', end)
  await ctx.tx
    .updateTable('people.correction')
    .set({ status: 'approved', decidedBy: ctx.actor.id, decidedAt: ctx.now.toISOString() })
    .where('id', '=', id)
    .execute()
  await ctx.audit('people.hours_corrected', {
    entity: 'staff',
    entityId: c.staffId,
    details: { day: c.day, from: toHhmm(start), to: toHhmm(end), reason: c.reason },
  })
}

export async function requestCorrection(ctx: Ctx, input: CorrectionInput) {
  const me = await requireMe(ctx)
  await ctx.lock(`people.clock:${me.id}`)
  const recorded = (await punches(ctx, { from: input.day, to: input.day, staffId: me.id }))[0]
  const planned = (await shiftsOf(ctx, input.day, input.day)).find((s) => s.staffId === me.id)
  let branchId = recorded?.branchId ?? planned?.branchId ?? me.homeBranchId ?? me.branchIds[0]
  // A venue server writes for its own branch only.
  if (await followsCloud(ctx.services, ctx.tx)) {
    const mine = []
    for (const id of [branchId, ...me.branchIds]) {
      if (id && (await runsThisBranch(ctx.inBranch(id)))) mine.push(id)
    }
    branchId = mine[0]
  }
  if (!branchId) throw invalid('not_your_branch', 'You are not set up to work in a branch')
  await addCorrection(ctx, me, branchId, input)
  await ctx.notify({
    kind: 'people.correction_waiting',
    permission: 'people.manage_attendance',
    branchId,
    params: { name: me.name, day: input.day },
    link: '/team/attendance',
  })
  await ctx.live('people.attendance', { branchId })
  return { ok: true as const }
}

export async function correctAttendance(ctx: Ctx, input: BodyOf<typeof peopleApi.correctAttendance>) {
  const { staffId, ...correction } = input
  await ctx.lock(`people.clock:${staffId}`)
  const staff = await findStaff(ctx, staffId)
  if (!staff?.branchIds.includes(ctx.branch)) throw notFound('Staff member')
  refuseOwn(ctx, staff)
  await apply(ctx, await addCorrection(ctx, staff, ctx.branch, correction))
  await ctx.live('people.attendance')
  return { ok: true as const }
}

export async function decideCorrection(ctx: Ctx, id: string, approve: boolean) {
  const row = await ctx.tx
    .selectFrom('people.correction')
    .selectAll()
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst()
  if (!row || row.branchId !== ctx.branch) throw notFound('Correction')
  if (row.status !== 'requested') throw conflict('already_decided', 'This was already decided')
  await ctx.lock(`people.clock:${row.staffId}`)
  const staff = (await findStaff(ctx, row.staffId)) as StaffRow
  refuseOwn(ctx, staff)
  if (approve) await apply(ctx, id)
  else {
    await ctx.tx
      .updateTable('people.correction')
      .set({ status: 'rejected', decidedBy: ctx.actor.id, decidedAt: ctx.now.toISOString() })
      .where('id', '=', id)
      .execute()
    await ctx.audit('people.correction_refused', {
      entity: 'staff',
      entityId: row.staffId,
      details: { day: row.day },
    })
  }
  if (staff.userId) {
    await ctx.notify({
      kind: approve ? 'people.correction_approved' : 'people.correction_rejected',
      userId: staff.userId,
      params: { day: row.day },
      link: '/my',
    })
  }
  await ctx.live('people.attendance')
  return { ok: true as const }
}

/** Today for a branch, which ends at its closing hour. */
export async function today(ctx: Ctx): Promise<string> {
  const branch = await getBranch(ctx)
  return businessDay(ctx.now, branch.closingHour)
}
