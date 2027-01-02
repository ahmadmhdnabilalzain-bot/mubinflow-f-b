import type {
  BodyOf,
  HolidayYearView,
  LeaveBalance,
  LeaveInput,
  LeaveRequest,
  peopleApi,
} from '@mubinflow/contracts'
import { localDate } from '@mubinflow/core'
import { labourRules } from '@mubinflow/uae-rules'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { protectFile } from '../../../platform/files.ts'
import { annualBalanceMilli, leaveDays, sickUsed } from '../domain/leave.ts'
import type { StaffRow } from '../infrastructure/mappers.ts'
import {
  approvedLeave,
  holidaysOf,
  myStaff,
  refuseOwn,
  requireEverywhere,
  requireMe,
  requireStaff,
  staffFor,
} from './common.ts'
import { payrollSettings } from './settings.ts'

export async function balances(ctx: Ctx, staff: StaffRow[]): Promise<LeaveBalance[]> {
  const leave = await approvedLeave(ctx)
  const adjustments = await ctx.tx
    .selectFrom('people.leaveAdjustment')
    .select(['staffId', 'daysMilli'])
    .execute()
  const today = localDate(ctx.now)
  const rules = labourRules(today)
  return staff.map((s) => {
    const mine = leave.filter((l) => l.staffId === s.id)
    const on = s.endDate && s.endDate < today ? s.endDate : today
    const sick = sickUsed(s.startDate, mine, on, rules)
    return {
      staffId: s.id,
      name: s.name,
      nameAr: s.nameAr,
      annualMilli: annualBalanceMilli({
        start: s.startDate,
        on,
        leave: mine,
        adjustmentsMilli: adjustments
          .filter((a) => a.staffId === s.id)
          .reduce((sum, a) => sum + a.daysMilli, 0),
        rules,
      }),
      sickFullUsed: sick.full,
      sickHalfUsed: sick.half,
      sickUnpaidUsed: sick.unpaid,
    }
  })
}

export async function requests(ctx: Ctx, staff: StaffRow[]): Promise<LeaveRequest[]> {
  const rows = await ctx.tx
    .selectFrom('people.leaveRequest')
    .selectAll()
    .orderBy('fromDate', 'desc')
    .orderBy('id')
    .execute()
  return rows.flatMap((r) => {
    const person = staff.find((s) => s.id === r.staffId)
    return person
      ? [
          {
            id: r.id,
            staffId: r.staffId,
            name: person.name,
            nameAr: person.nameAr,
            kind: r.kind as LeaveRequest['kind'],
            from: r.fromDate,
            to: r.toDate,
            days: leaveDays({ from: r.fromDate, to: r.toDate }).length,
            note: r.note,
            fileId: r.fileId,
            typeName: r.typeName,
            typeNameAr: r.typeNameAr,
            status: r.status as LeaveRequest['status'],
          },
        ]
      : []
  })
}

export async function myLeave(ctx: Ctx) {
  const me = await myStaff(ctx)
  const year = Number(localDate(ctx.now).slice(0, 4))
  return {
    balance: me ? ((await balances(ctx, [me]))[0] ?? null) : null,
    requests: me ? await requests(ctx, [me]) : [],
    holidays: (await holidaysOf(ctx, year)).days,
    types: (await payrollSettings(ctx)).leaveTypes,
  }
}

export async function listLeave(ctx: Ctx) {
  const staff = await staffFor(ctx, 'people.approve_leave')
  const today = localDate(ctx.now)
  return {
    types: (await payrollSettings(ctx)).leaveTypes,
    requests: await requests(ctx, staff),
    balances: await balances(
      ctx,
      staff.filter((s) => !s.endDate || s.endDate >= today),
    ),
  }
}

async function insert(ctx: Ctx, staff: StaffRow, input: LeaveInput, status: 'requested' | 'approved') {
  await ctx.lock(`people.leave:${staff.id}`)
  if (input.from < staff.startDate || (staff.endDate && input.to > staff.endDate)) {
    throw invalid('outside_employment', 'These days are before the start date or after the last day')
  }
  const clash = await ctx.tx
    .selectFrom('people.leaveRequest')
    .select('id')
    .where('staffId', '=', staff.id)
    .where('status', 'in', ['requested', 'approved'])
    .where('fromDate', '<=', input.to)
    .where('toDate', '>=', input.from)
    .executeTakeFirst()
  if (clash) throw conflict('leave_overlaps', 'There is already leave on these days')
  const days = leaveDays(input).length
  const rules = labourRules(input.from)
  const most =
    input.kind === 'parental'
      ? rules.parentalDays
      : input.kind === 'bereavement'
        ? rules.bereavementDays
        : 366
  if (days > most)
    throw invalid('leave_too_long', 'This is more days than the law gives for this kind of leave')
  const type =
    input.kind === 'other' ? (await payrollSettings(ctx)).leaveTypes.find((t) => t.id === input.typeId) : null
  if (input.kind === 'other') {
    if (!type) throw notFound('Kind of leave')
    if (type.daysPerYear !== null) {
      const year = input.from.slice(0, 4)
      const before = await ctx.tx
        .selectFrom('people.leaveRequest')
        .select(['fromDate', 'toDate'])
        .where('staffId', '=', staff.id)
        .where('typeId', '=', type.id)
        .where('status', 'in', ['requested', 'approved'])
        .execute()
      const inYear = [...before.map((b) => ({ from: b.fromDate, to: b.toDate })), input]
        .flatMap(leaveDays)
        .filter((day) => day.startsWith(year)).length
      if (inYear > type.daysPerYear)
        throw invalid('leave_too_long', 'This is more days than are given for this kind of leave')
    }
  }
  // A doctor's note is nobody's business but that of the person who decides.
  if (input.fileId) await protectFile(ctx, input.fileId, 'people.approve_leave')
  await ctx.tx
    .insertInto('people.leaveRequest')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      staffId: staff.id,
      kind: input.kind,
      fromDate: input.from,
      toDate: input.to,
      note: input.note ?? null,
      fileId: input.fileId ?? null,
      typeId: type?.id ?? null,
      typeName: type?.name ?? null,
      typeNameAr: type?.nameAr ?? null,
      typePaid: type?.paid ?? null,
      status,
      decidedBy: status === 'approved' ? ctx.actor.id : null,
      decidedAt: status === 'approved' ? ctx.now.toISOString() : null,
    })
    .execute()
  await ctx.live('people.leave', { branchId: null })
}

export async function requestLeave(ctx: Ctx, input: LeaveInput) {
  const me = await requireMe(ctx)
  await ctx.lock(`people.leave:${me.id}`)
  if (input.kind === 'annual') {
    const [balance] = await balances(ctx, [me])
    // What is already waiting for an answer is spoken for.
    const waiting = (await requests(ctx, [me]))
      .filter((r) => r.kind === 'annual' && r.status === 'requested')
      .reduce((sum, r) => sum + r.days, 0)
    if (balance && (leaveDays(input).length + waiting) * 1000 > balance.annualMilli) {
      throw invalid('not_enough_leave', 'You do not have that many days of annual leave')
    }
  }
  await insert(ctx, me, input, 'requested')
  await ctx.notify({
    kind: 'people.leave_waiting',
    permission: 'people.approve_leave',
    branchId: me.homeBranchId,
    params: { name: me.name },
    link: '/team/leave',
  })
  return { ok: true as const }
}

export async function addLeave(ctx: Ctx, input: BodyOf<typeof peopleApi.addLeave>) {
  const { staffId, ...leave } = input
  const staff = await requireStaff(ctx, staffId, 'people.approve_leave')
  refuseOwn(ctx, staff)
  await insert(ctx, staff, leave, 'approved')
  await ctx.audit('people.leave_added', {
    entity: 'staff',
    entityId: staffId,
    details: { name: staff.name, kind: leave.kind, from: leave.from, to: leave.to },
  })
  return { ok: true as const }
}

const lockedRequest = async (ctx: Ctx, id: string) => {
  const row = await ctx.tx
    .selectFrom('people.leaveRequest')
    .selectAll()
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst()
  if (!row) throw notFound('Leave request')
  return row
}

export async function decideLeave(ctx: Ctx, id: string, approve: boolean) {
  const row = await lockedRequest(ctx, id)
  const staff = await requireStaff(ctx, row.staffId, 'people.approve_leave')
  refuseOwn(ctx, staff)
  // Approved leave can still be taken back before it starts.
  const takeBack = !approve && row.status === 'approved' && row.fromDate > localDate(ctx.now)
  if (row.status !== 'requested' && !takeBack) throw conflict('already_decided', 'This was already decided')
  await ctx.tx
    .updateTable('people.leaveRequest')
    .set({
      status: approve ? 'approved' : 'rejected',
      decidedBy: ctx.actor.id,
      decidedAt: ctx.now.toISOString(),
    })
    .where('id', '=', id)
    .execute()
  await ctx.audit(approve ? 'people.leave_approved' : 'people.leave_refused', {
    entity: 'staff',
    entityId: row.staffId,
    details: { name: staff.name, from: row.fromDate, to: row.toDate },
  })
  if (staff.userId) {
    await ctx.notify({
      kind: approve ? 'people.leave_approved' : 'people.leave_rejected',
      userId: staff.userId,
      params: { day: row.fromDate },
      link: '/my',
    })
  }
  await ctx.live('people.leave', { branchId: null })
  return { ok: true as const }
}

export async function cancelMyLeave(ctx: Ctx, id: string) {
  const me = await requireMe(ctx)
  const row = await lockedRequest(ctx, id)
  if (row.staffId !== me.id) throw notFound('Leave request')
  if (row.status !== 'requested') throw conflict('already_decided', 'This was already decided')
  await ctx.tx.updateTable('people.leaveRequest').set({ status: 'cancelled' }).where('id', '=', id).execute()
  await ctx.live('people.leave', { branchId: null })
  return { ok: true as const }
}

export async function adjustLeave(ctx: Ctx, input: BodyOf<typeof peopleApi.adjustLeave>) {
  const staff = await requireStaff(ctx, input.staffId, 'people.approve_leave')
  refuseOwn(ctx, staff)
  await ctx.tx
    .insertInto('people.leaveAdjustment')
    .values({ id: ctx.newId(), companyId: ctx.companyId, ...input })
    .execute()
  await ctx.audit('people.leave_adjusted', {
    entity: 'staff',
    entityId: staff.id,
    details: { name: staff.name, days: input.daysMilli / 1000, reason: input.reason },
  })
  await ctx.live('people.leave', { branchId: null })
  return { ok: true as const }
}

export async function saveHolidays(
  ctx: Ctx,
  year: number,
  input: BodyOf<typeof peopleApi.saveHolidays>,
): Promise<HolidayYearView> {
  requireEverywhere(ctx, 'people.manage_staff')
  if (input.days.some((d) => !d.date.startsWith(`${year}-`)))
    throw invalid('wrong_year', 'A date is in another year')
  const values = {
    days: json(input.days),
    ramadanFrom: input.ramadanFrom,
    ramadanTo: input.ramadanTo,
  }
  await ctx.tx
    .insertInto('people.holidayYear')
    .values({ id: ctx.newId(), companyId: ctx.companyId, year, ...values })
    .onConflict((c) => c.columns(['companyId', 'year']).doUpdateSet(values))
    .execute()
  await ctx.audit('people.holidays_saved', { details: { year } })
  await ctx.live('people', { branchId: null })
  return holidaysOf(ctx, year)
}
