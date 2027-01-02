import type { BodyOf, Job, peopleApi, RotaWeek, ShiftInput, Swap } from '@mubinflow/contracts'
import { addDays, localDate } from '@mubinflow/core'
import { labourRules } from '@mubinflow/uae-rules'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { followsCloud } from '../../../platform/responsibility.ts'
import { getBranch, listBranches } from '../../identity/index.ts'
import { rateOn, wageOf } from '../domain/pay.ts'
import { rotaWarnings, shiftCost, shortHours } from '../domain/rota.ts'
import { forbidden, swapEffect } from '../domain/swap.ts'
import { datesBetween, weekStart } from '../domain/time.ts'
import {
  IN_CHARGE_SLACK_MINUTES,
  inChargeGrace,
  isExpired,
  minutesWithoutInCharge,
  needsPersonInCharge,
} from '../domain/training.ts'
import { type ShiftRow, toPerson, toShift } from '../infrastructure/mappers.ts'
import { allStaff, approvedLeave, calendar, myStaff, requireMe } from './common.ts'
import { payrollSettings } from './settings.ts'

const lockRota = (ctx: Ctx, branchId: string) => ctx.lock(`people.rota:${branchId}`)

const shiftsBetween = (ctx: Ctx, from: string, to: string) =>
  ctx.tx
    .selectFrom('people.shift')
    .selectAll()
    .where('day', '>=', from)
    .where('day', '<=', to)
    .orderBy('day')
    .orderBy('startTime')
    .orderBy('id')
    .execute()

const ruleShape = (s: ShiftRow) => ({
  id: s.id,
  staffId: s.staffId,
  day: s.day,
  from: s.startTime,
  to: s.endTime,
  breakMinutes: s.breakMinutes,
  job: s.job,
})

async function swaps(
  ctx: Ctx,
  filter: (s: { branchId: string; status: string }) => boolean,
): Promise<Swap[]> {
  const rows = await ctx.tx
    .selectFrom('people.swap as w')
    .innerJoin('people.shift as s', 's.id', 'w.shiftId')
    .select([
      'w.id',
      'w.shiftId',
      'w.branchId',
      'w.status',
      'w.fromStaffId',
      'w.toStaffId',
      's.day',
      's.startTime',
      's.endTime',
    ])
    .orderBy('s.day')
    .execute()
  const staff = new Map((await allStaff(ctx)).map((s) => [s.id, toPerson(s)]))
  return rows.filter(filter).flatMap((r) => {
    const fromStaff = staff.get(r.fromStaffId)
    return fromStaff
      ? [
          {
            id: r.id,
            shiftId: r.shiftId,
            day: r.day,
            from: r.startTime,
            to: r.endTime,
            fromStaff,
            toStaff: r.toStaffId ? (staff.get(r.toStaffId) ?? null) : null,
            status: r.status as Swap['status'],
          },
        ]
      : []
  })
}

/** What the labour rules are checked against for one week of one branch. */
async function weekFacts(ctx: Ctx, branch: Awaited<ReturnType<typeof getBranch>>, week: string) {
  const end = addDays(week, 6)
  const days = datesBetween(week, end)
  const staff = (await allStaff(ctx)).filter(
    (s) => s.branchIds.includes(branch.id) && s.startDate <= end && (!s.endDate || s.endDate >= week),
  )
  // The days before show a missing rest day, the day after a short night, and three weeks' hours.
  const surrounding = await shiftsBetween(ctx, addDays(week, -20), addDays(end, 1))
  const leave = await approvedLeave(ctx)
  const leaveDays = staff.flatMap((s) =>
    days.flatMap((day) => {
      const found = leave.find((l) => l.staffId === s.id && l.from <= day && l.to >= day)
      return found ? [{ staffId: s.id, day, kind: found.kind }] : []
    }),
  )
  const cards = await ctx.tx
    .selectFrom('people.document')
    .select(['staffId', 'expiresOn'])
    .where('kind', '=', 'health_card')
    .where('removedAt', 'is', null)
    .where('expiresOn', 'is not', null)
    .orderBy('expiresOn')
    .execute()
  const trained = await ctx.tx
    .selectFrom('people.document')
    .select(['staffId', 'expiresOn'])
    .where('kind', '=', 'food_training')
    .where('course', '=', 'alcohol_service')
    .where('removedAt', 'is', null)
    .execute()
  // One with no end date holds for ever.
  const trainedUntil = (id: string) => {
    const mine = trained.filter((d) => d.staffId === id)
    if (mine.length === 0) return null
    return mine
      .map((d) => d.expiresOn ?? '9999-12-31')
      .sort()
      .at(-1) as string
  }
  const cal = await calendar(ctx, addDays(week, -20), end)
  const people = staff.map((s) => ({
    id: s.id,
    startDate: s.startDate,
    endDate: s.endDate,
    dailyHours: s.dailyHours,
    birthDate: s.birthDate,
    outdoor: s.outdoor,
    alcoholTrainedUntil: trainedUntil(s.id),
    job: s.job,
    // The card that lasts longest is the one in force.
    healthCardExpiresOn: cards.findLast((c) => c.staffId === s.id)?.expiresOn ?? null,
    restDay: s.restDay,
  }))
  const context = {
    rules: labourRules(week),
    isRamadan: cal.isRamadan,
    onLeave: (id: string, day: string) => leaveDays.some((l) => l.staffId === id && l.day === day),
    alcoholBranch: branch.alcoholLicensed,
    abuDhabi: branch.emirate === 'AUH',
    holidays: new Set(cal.holidays.keys()),
  }
  return { week, days, end, staff, people, surrounding, leaveDays, cal, context }
}

/** Pay is not copied to venue servers, so there no cost is shown. */
async function payRows(ctx: Ctx) {
  const see = ctx.can('people.view_labour_cost') && !(await followsCloud(ctx.services, ctx.tx))
  return { see, rows: see ? await ctx.tx.selectFrom('people.pay').selectAll().orderBy('id').execute() : [] }
}

/** What carrying out each swap would change, for those where it is known who takes the shift. */
async function swapChecks(
  ctx: Ctx,
  branchId: string,
  open: readonly Swap[],
  taker?: string,
): Promise<Swap[]> {
  const branch = await getBranch(ctx, branchId)
  const pay = await payRows(ctx)
  const weeks = new Map<string, Awaited<ReturnType<typeof weekFacts>>>()
  const out: Swap[] = []
  for (const swap of open) {
    const toId = swap.toStaff?.id ?? taker
    const week = weekStart(swap.day)
    const facts = weeks.get(week) ?? (await weekFacts(ctx, branch, week))
    weeks.set(week, facts)
    const shift = facts.surrounding.find((s) => s.id === swap.shiftId)
    const from = facts.people.find((p) => p.id === swap.fromStaff.id)
    const to = facts.people.find((p) => p.id === toId)
    if (!shift || !from || !to) {
      out.push(swap)
      continue
    }
    const payOf = (id: string) => {
      const rate = rateOn(
        pay.rows.filter((p) => p.staffId === id),
        swap.day,
      )
      const person = facts.staff.find((s) => s.id === id)
      return rate && person ? { monthlyWageFils: wageOf(rate), weeklyHours: person.weeklyHours } : null
    }
    const check = swapEffect({
      week,
      shift: ruleShape(shift),
      from,
      to,
      shifts: facts.surrounding.map(ruleShape),
      context: facts.context,
      ...(pay.see ? { pay: { from: payOf(from.id), to: payOf(to.id) } } : {}),
    })
    out.push({ ...swap, check })
  }
  return out
}

export async function rotaWeek(ctx: Ctx, anyDay: string): Promise<RotaWeek> {
  const branch = await getBranch(ctx)
  const week = weekStart(anyDay)
  const days = datesBetween(week, addDays(week, 6))
  const end = days[6] as string
  const facts = await weekFacts(ctx, branch, week)
  const { staff, surrounding, leaveDays, cal } = facts
  const here = surrounding.filter((s) => s.branchId === ctx.branch && s.day >= week && s.day <= end)
  const inCharge = needsPersonInCharge(branch.emirate)
    ? await ctx.tx
        .selectFrom('people.document')
        .select(['staffId', 'expiresOn'])
        .where('kind', '=', 'food_training')
        .where('course', '=', 'person_in_charge')
        .where('removedAt', 'is', null)
        .execute()
    : []
  const branchStaff = new Set(staff.map((s) => s.id))
  const certifiedOn = (day: string) =>
    new Set(
      inCharge
        .filter((c) => branchStaff.has(c.staffId) && !isExpired(c.expiresOn, day))
        .map((c) => c.staffId),
    )
  const noPersonInCharge = (day: string) => {
    if (!needsPersonInCharge(branch.emirate)) return false
    const certified = certifiedOn(day)
    const planned = here
      .filter((s) => s.day === day && s.staffId)
      .map((s) => ({ from: s.startTime, to: s.endTime, certified: certified.has(s.staffId ?? '') }))
    return minutesWithoutInCharge(planned) >= IN_CHARGE_SLACK_MINUTES
  }
  // The last certified person of the branch who has left, for the days allowed to replace them.
  const gone = inCharge.length
    ? (await allStaff(ctx)).filter(
        (s) => s.branchIds.includes(ctx.branch) && inCharge.some((c) => c.staffId === s.id),
      )
    : []
  const graceOn = (day: string) => {
    if ([...certifiedOn(day)].some((id) => !gone.some((s) => s.id === id && s.endDate && s.endDate < day))) {
      return null
    }
    const left = gone
      .flatMap((s) => (s.endDate && s.endDate < day ? [s.endDate] : []))
      .sort()
      .at(-1)
    return inChargeGrace(branch.emirate, left ?? null, day)
  }
  const warnings = rotaWarnings(
    week,
    facts.people,
    surrounding.filter((s) => s.day <= end).map(ruleShape),
    facts.context,
  )
  const needs = await ctx.tx
    .selectFrom('people.need')
    .select(['weekday', 'fromHour as from', 'toHour as to', 'job', 'count'])
    .where('branchId', '=', ctx.branch)
    .orderBy('weekday')
    .orderBy('fromHour')
    .execute()
  const typedNeeds = needs.map((n) => ({ ...n, job: n.job as Job }))
  const { see: seeCost, rows: pay } = await payRows(ctx)
  const sales = seeCost
    ? await ctx.tx
        .selectFrom('people.sale')
        .select(['businessDay', 'netFils'])
        .where('branchId', '=', ctx.branch)
        .where('businessDay', '>=', addDays(week, -28))
        .where('businessDay', '<', week)
        .execute()
    : []
  const cost = (day: string) =>
    here
      .filter((s) => s.day === day && s.staffId)
      .reduce((sum, s) => {
        const person = staff.find((p) => p.id === s.staffId)
        const rate = rateOn(
          pay.filter((p) => p.staffId === s.staffId),
          day,
        )
        return person && rate ? sum + shiftCost(wageOf(rate), person.weeklyHours, toShift(s).minutes) : sum
      }, 0)
  /** The same weekday over the last four weeks, counting only weeks with sales. */
  const expected = (day: string) => {
    const totals = [7, 14, 21, 28]
      .map((back) => sales.filter((s) => s.businessDay === addDays(day, -back)))
      .filter((rows) => rows.length > 0)
      .map((rows) => rows.reduce((sum, r) => sum + r.netFils, 0))
    return totals.length ? Math.round(totals.reduce((a, b) => a + b, 0) / totals.length) : null
  }
  const templates = await ctx.tx
    .selectFrom('people.shiftTemplate')
    .select(['id', 'name', 'startTime as from', 'endTime as to', 'breakMinutes'])
    .where('branchId', '=', ctx.branch)
    .orderBy('startTime')
    .execute()
  const shape = here.map(ruleShape)
  return {
    weekStart: week,
    days: days.map((date) => {
      const holiday = cal.holidays.get(date)
      return {
        date,
        holiday: holiday ? { name: holiday.name, nameAr: holiday.nameAr } : null,
        ramadan: cal.isRamadan(date),
        plannedCostFils: seeCost ? cost(date) : null,
        expectedSalesFils: seeCost ? expected(date) : null,
        short: shortHours(date, typedNeeds, shape),
        noPersonInCharge: noPersonInCharge(date),
        inChargeGrace: noPersonInCharge(date) ? graceOn(date) : null,
      }
    }),
    staff: staff.map((s) => ({ ...toPerson(s), restDay: s.restDay, weeklyHours: s.weeklyHours })),
    shifts: here.map(toShift),
    leave: leaveDays,
    warnings,
    templates,
    needs: typedNeeds,
    swaps: await swapChecks(
      ctx,
      ctx.branch,
      await swaps(
        ctx,
        (s) => s.branchId === ctx.branch && (s.status === 'requested' || s.status === 'accepted'),
      ),
    ),
    labourTargetBp: (await payrollSettings(ctx)).labourTargetBp,
    unpublished: here.filter((s) => s.publishedAt === null).length,
  }
}

async function requireBranchStaff(ctx: Ctx, staffId: string) {
  const row = await ctx.tx.selectFrom('people.staff').selectAll().where('id', '=', staffId).executeTakeFirst()
  if (!row?.branchIds.includes(ctx.branch)) throw notFound('Staff member')
  return row
}

const branchShift = async (ctx: Ctx, id: string) => {
  const row = await ctx.tx
    .selectFrom('people.shift')
    .selectAll()
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst()
  if (row && row.branchId !== ctx.branch) throw notFound('Shift')
  return row
}

const cancelSwaps = (ctx: Ctx, shiftId: string) =>
  ctx.tx
    .updateTable('people.swap')
    .set({ status: 'cancelled' })
    .where('shiftId', '=', shiftId)
    .where('status', 'in', ['requested', 'accepted'])
    .execute()

/** A shift people already saw: tell the person it is no longer theirs. */
async function tellRemoved(ctx: Ctx, shift: { staffId: string | null; day: string }) {
  if (!shift.staffId) return
  const person = (await allStaff(ctx)).find((s) => s.id === shift.staffId)
  if (!person?.userId) return
  await ctx.notify({
    kind: 'people.shift_removed',
    userId: person.userId,
    params: { day: shift.day },
    link: '/my',
  })
}

export async function saveShift(ctx: Ctx, id: string, input: ShiftInput) {
  await lockRota(ctx, ctx.branch)
  if (input.from === input.to) throw invalid('empty_shift', 'A shift needs a start and a different end')
  if (input.staffId) await requireBranchStaff(ctx, input.staffId)
  const before = await branchShift(ctx, id)
  const values = {
    staffId: input.staffId,
    day: input.day,
    startTime: input.from,
    endTime: input.to,
    breakMinutes: input.breakMinutes,
    job: input.job,
    publishedAt: null,
  }
  if (before) {
    await cancelSwaps(ctx, id)
    if (before.publishedAt && (before.staffId !== input.staffId || before.day !== input.day)) {
      await tellRemoved(ctx, before)
    }
    await ctx.tx.updateTable('people.shift').set(values).where('id', '=', id).execute()
  } else {
    await ctx.tx
      .insertInto('people.shift')
      .values({ id, companyId: ctx.companyId, branchId: ctx.branch, ...values })
      .execute()
  }
  await ctx.live('people.rota')
  return { ok: true as const }
}

export async function removeShift(ctx: Ctx, id: string) {
  await lockRota(ctx, ctx.branch)
  const row = await branchShift(ctx, id)
  if (!row) throw notFound('Shift')
  await cancelSwaps(ctx, id)
  await ctx.tx.deleteFrom('people.shift').where('id', '=', id).execute()
  if (row.publishedAt) await tellRemoved(ctx, row)
  await ctx.live('people.rota')
  return { ok: true as const }
}

export async function copyWeek(ctx: Ctx, input: BodyOf<typeof peopleApi.copyWeek>) {
  const from = weekStart(input.fromWeek)
  const to = weekStart(input.toWeek)
  if (from === to) throw invalid('same_week', 'Choose another week to copy from')
  await lockRota(ctx, ctx.branch)
  const existing = await ctx.tx
    .selectFrom('people.shift')
    .select('id')
    .where('branchId', '=', ctx.branch)
    .where('day', '>=', to)
    .where('day', '<=', addDays(to, 6))
    .executeTakeFirst()
  if (existing) throw conflict('week_not_empty', 'This week already has shifts')
  const staff = await allStaff(ctx)
  const source = (await shiftsBetween(ctx, from, addDays(from, 6))).filter((s) => s.branchId === ctx.branch)
  const offset = (Date.parse(to) - Date.parse(from)) / 86_400_000
  const rows = source.map((s) => {
    const day = addDays(s.day, offset)
    const person = staff.find((p) => p.id === s.staffId)
    const gone = !person || (person.endDate && person.endDate < day) || !person.branchIds.includes(ctx.branch)
    return {
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      staffId: gone ? null : s.staffId,
      day,
      startTime: s.startTime,
      endTime: s.endTime,
      breakMinutes: s.breakMinutes,
      job: s.job,
    }
  })
  if (rows.length) await ctx.tx.insertInto('people.shift').values(rows).execute()
  await ctx.live('people.rota')
  return { added: rows.length }
}

export async function publishWeek(ctx: Ctx, anyDay: string) {
  const week = weekStart(anyDay)
  await lockRota(ctx, ctx.branch)
  const rows = await ctx.tx
    .updateTable('people.shift')
    .set({ publishedAt: ctx.now.toISOString() })
    .where('branchId', '=', ctx.branch)
    .where('day', '>=', week)
    .where('day', '<=', addDays(week, 6))
    .where('publishedAt', 'is', null)
    .returning('staffId')
    .execute()
  const affected = new Set(rows.map((r) => r.staffId))
  for (const person of await allStaff(ctx)) {
    if (person.userId && affected.has(person.id)) {
      await ctx.notify({
        kind: 'people.rota_published',
        userId: person.userId,
        params: { week },
        link: '/my',
      })
    }
  }
  await ctx.audit('people.rota_published', { details: { week, shifts: rows.length } })
  await ctx.live('people.rota')
  return { published: rows.length }
}

export async function saveTemplate(ctx: Ctx, id: string, input: BodyOf<typeof peopleApi.saveTemplate>) {
  const before = await ctx.tx
    .selectFrom('people.shiftTemplate')
    .select('branchId')
    .where('id', '=', id)
    .executeTakeFirst()
  if (before && before.branchId !== ctx.branch) throw notFound('Template')
  const values = {
    name: input.name,
    startTime: input.from,
    endTime: input.to,
    breakMinutes: input.breakMinutes,
  }
  await ctx.tx
    .insertInto('people.shiftTemplate')
    .values({ id, companyId: ctx.companyId, branchId: ctx.branch, ...values })
    .onConflict((c) => c.column('id').doUpdateSet(values))
    .execute()
  await ctx.live('people.rota')
  return { ok: true as const }
}

export async function removeTemplate(ctx: Ctx, id: string) {
  await ctx.tx
    .deleteFrom('people.shiftTemplate')
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .execute()
  await ctx.live('people.rota')
  return { ok: true as const }
}

export async function saveNeeds(ctx: Ctx, input: BodyOf<typeof peopleApi.saveNeeds>) {
  await lockRota(ctx, ctx.branch)
  await ctx.tx.deleteFrom('people.need').where('branchId', '=', ctx.branch).execute()
  if (input.needs.length) {
    await ctx.tx
      .insertInto('people.need')
      .values(
        input.needs.map((n) => ({
          id: ctx.newId(),
          companyId: ctx.companyId,
          branchId: ctx.branch,
          weekday: n.weekday,
          fromHour: n.from,
          toHour: n.to,
          job: n.job,
          count: n.count,
        })),
      )
      .execute()
  }
  await ctx.live('people.rota')
  return { ok: true as const }
}

/* ---------- The staff's own side ---------- */

export async function myRota(ctx: Ctx) {
  const me = await myStaff(ctx)
  if (!me) return { staff: null, shifts: [], colleagues: [], mine: [], offered: [] }
  const today = localDate(ctx.now)
  const published = (await shiftsBetween(ctx, addDays(today, -1), addDays(today, 35))).filter(
    (s) => s.publishedAt,
  )
  const branches = new Map((await listBranches(ctx)).map((b) => [b.id, b]))
  const open = await swaps(ctx, (s) => s.status === 'requested' || s.status === 'accepted')
  const colleagues = (await allStaff(ctx)).filter(
    (s) => s.id !== me.id && !s.endDate && s.branchIds.some((b) => me.branchIds.includes(b)),
  )
  const offeredShifts = new Set(published.filter((s) => me.branchIds.includes(s.branchId)).map((s) => s.id))
  return {
    staff: toPerson(me),
    shifts: published
      .filter((s) => s.staffId === me.id && s.day >= today)
      .map((s) => ({
        ...toShift(s),
        branchName: branches.get(s.branchId)?.name ?? '',
        branchNameAr: branches.get(s.branchId)?.nameAr ?? null,
      })),
    colleagues: colleagues.map(toPerson),
    mine: open.filter((s) => s.fromStaff.id === me.id && s.day >= today),
    offered: await ownEffect(
      ctx,
      me.id,
      open.filter(
        (s) =>
          s.status === 'requested' &&
          s.fromStaff.id !== me.id &&
          (!s.toStaff || s.toStaff.id === me.id) &&
          offeredShifts.has(s.shiftId) &&
          s.day >= today,
      ),
    ),
  }
}

async function ownEffect(ctx: Ctx, me: string, offered: readonly Swap[]): Promise<Swap[]> {
  const out: Swap[] = []
  for (const swap of offered) {
    // Each offered shift may be in another of the person's branches.
    const { branchId } = await ctx.tx
      .selectFrom('people.shift')
      .select('branchId')
      .where('id', '=', swap.shiftId)
      .executeTakeFirstOrThrow()
    const [checked = swap] = await swapChecks(ctx, branchId, [swap], me)
    const check = checked.check && {
      ...checked.check,
      // What concerns the colleague who gives the shift away is theirs and the manager's.
      warnings: checked.check.warnings.filter((w) => w.staffId === me),
      needsAccept: forbidden(checked.check.warnings.filter((w) => w.staffId === me)).length > 0,
      costChangeFils: null,
    }
    out.push(check ? { ...checked, check } : checked)
  }
  return out
}

export async function requestSwap(ctx: Ctx, input: BodyOf<typeof peopleApi.requestSwap>) {
  const me = await requireMe(ctx)
  const shift = await ctx.tx
    .selectFrom('people.shift')
    .selectAll()
    .where('id', '=', input.shiftId)
    .forUpdate()
    .executeTakeFirst()
  if (!shift || shift.staffId !== me.id || !shift.publishedAt) throw notFound('Shift')
  if (shift.day < localDate(ctx.now)) throw invalid('shift_past', 'This shift is over')
  if (input.toStaffId) {
    const other = await ctx.tx
      .selectFrom('people.staff')
      .select('branchIds')
      .where('id', '=', input.toStaffId)
      .executeTakeFirst()
    if (!other?.branchIds.includes(shift.branchId) || input.toStaffId === me.id) throw notFound('Colleague')
  }
  const open = await ctx.tx
    .selectFrom('people.swap')
    .select('id')
    .where('shiftId', '=', shift.id)
    .where('status', 'in', ['requested', 'accepted'])
    .executeTakeFirst()
  if (open) throw conflict('swap_open', 'A swap for this shift is already waiting')
  await ctx.tx
    .insertInto('people.swap')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: shift.branchId,
      shiftId: shift.id,
      fromStaffId: me.id,
      toStaffId: input.toStaffId,
      status: 'requested',
    })
    .execute()
  await ctx.live('people.rota', { branchId: shift.branchId })
  return { ok: true as const }
}

export async function answerSwap(ctx: Ctx, id: string, answer: 'accept' | 'cancel') {
  const me = await requireMe(ctx)
  const swap = await ctx.tx
    .selectFrom('people.swap')
    .selectAll()
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst()
  if (!swap) throw notFound('Swap')
  if (answer === 'cancel') {
    if (swap.fromStaffId !== me.id) throw notFound('Swap')
    if (swap.status !== 'requested' && swap.status !== 'accepted')
      throw conflict('swap_gone', 'This swap is already decided')
    await ctx.tx.updateTable('people.swap').set({ status: 'cancelled' }).where('id', '=', id).execute()
  } else {
    if (
      swap.fromStaffId === me.id ||
      (swap.toStaffId && swap.toStaffId !== me.id) ||
      !me.branchIds.includes(swap.branchId)
    ) {
      throw notFound('Swap')
    }
    if (swap.status !== 'requested') throw conflict('swap_gone', 'Someone else was faster')
    await ctx.tx
      .updateTable('people.swap')
      .set({ status: 'accepted', toStaffId: me.id })
      .where('id', '=', id)
      .execute()
    await ctx.notify({
      kind: 'people.swap_waiting',
      permission: 'people.plan_rota',
      branchId: swap.branchId,
      params: { name: me.name },
      link: '/team/rota',
    })
  }
  await ctx.live('people.rota', { branchId: swap.branchId })
  return { ok: true as const }
}

export async function decideSwap(ctx: Ctx, id: string, approve: boolean, acceptWarnings = false) {
  await lockRota(ctx, ctx.branch)
  const swap = await ctx.tx
    .selectFrom('people.swap')
    .selectAll()
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst()
  if (!swap || swap.branchId !== ctx.branch) throw notFound('Swap')
  if (swap.status !== 'accepted' && !(swap.status === 'requested' && !approve)) {
    throw conflict('swap_gone', 'This swap cannot be decided now')
  }
  if (approve) {
    // Two servers may each have taken a swap for this shift. Only the one that still fits is carried out.
    const held = await ctx.tx
      .selectFrom('people.shift')
      .select('staffId')
      .where('id', '=', swap.shiftId)
      .executeTakeFirst()
    if (held?.staffId !== swap.fromStaffId) throw conflict('swap_gone', 'This swap cannot be decided now')
    // Checked again now: the rota may have changed since the manager looked.
    const [checked] = await swapChecks(
      ctx,
      ctx.branch,
      (await swaps(ctx, (s) => s.branchId === ctx.branch && s.status === 'accepted')).filter(
        (s) => s.id === id,
      ),
    )
    if (checked?.check?.needsAccept && !acceptWarnings) {
      throw conflict('swap_breaks_rules', 'This swap breaks a labour rule. Read the warnings first')
    }
  }
  await ctx.tx
    .updateTable('people.swap')
    .set({ status: approve ? 'approved' : 'rejected' })
    .where('id', '=', id)
    .execute()
  if (approve) {
    await ctx.tx
      .updateTable('people.shift')
      .set({ staffId: swap.toStaffId })
      .where('id', '=', swap.shiftId)
      .execute()
  }
  const shift = await ctx.tx
    .selectFrom('people.shift')
    .select('day')
    .where('id', '=', swap.shiftId)
    .executeTakeFirstOrThrow()
  for (const person of await allStaff(ctx)) {
    if (person.userId && (person.id === swap.fromStaffId || person.id === swap.toStaffId)) {
      await ctx.notify({
        kind: approve ? 'people.swap_approved' : 'people.swap_rejected',
        userId: person.userId,
        params: { day: shift.day },
        link: '/my',
      })
    }
  }
  await ctx.audit(approve ? 'people.swap_approved' : 'people.swap_rejected', {
    entity: 'shift',
    entityId: swap.shiftId,
  })
  await ctx.live('people.rota')
  return { ok: true as const }
}
