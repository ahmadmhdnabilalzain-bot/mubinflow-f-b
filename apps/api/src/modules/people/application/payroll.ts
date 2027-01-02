import type {
  Adjustment,
  AdjustmentInput,
  Advance,
  AdvanceInput,
  ItemKind,
  Job,
  PayChange,
  PayItem,
  PayLine,
  Payroll,
  PayrollSettings,
  PayrollSummary,
  Payslip,
  PayWarning,
  Settlement,
  WageFile,
  WageStanding,
  WageTransfersInput,
} from '@mubinflow/contracts'
import { addDays, applyRate, localDate, roundDiv } from '@mubinflow/core'
import { deductionLimits, emiratiRules, labourRules, wageDueRules } from '@mubinflow/uae-rules'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { ridersOfOrders } from '../../channels/index.ts'
import { getCompany } from '../../identity/index.ts'
import { workOfDay } from '../domain/attendance.ts'
import { gratuity } from '../domain/gratuity.ts'
import { annualBalanceMilli } from '../domain/leave.ts'
import {
  employedDays,
  type LineInput,
  type LineResult,
  type PayRate,
  payLine,
  rateOn,
  unpaidDaysUntil,
  variableItems,
  type WorkedDay,
  wageOf,
} from '../domain/pay.ts'
import { type Sharer, sharePool } from '../domain/share.ts'
import { monthEnd, monthStart, nextMonth, previousMonth, weekStart } from '../domain/time.ts'
import { wageStanding } from '../domain/wages.ts'
import { wageFile } from '../domain/wps.ts'
import type { StaffRow } from '../infrastructure/mappers.ts'
import {
  allStaff,
  approvedLeave,
  calendar,
  myStaff,
  punches,
  refuseOwn,
  requireEverywhere,
  requireStaff,
  staffFor,
  unsealEach,
} from './common.ts'
import { payrollSettings } from './settings.ts'

/** Wages of a month are due early in the next one. */
export function dueOn(month: string): string {
  const following = nextMonth(month)
  const day = wageDueRules(`${following}-01`).dueDay
  return `${following}-${String(day).padStart(2, '0')}`
}

/** Put right in a later month for an approved one. */
interface Correction {
  month: string
  staffId: string
  amountFils: number
  minutes: number
  /** Minutes by branch that now count in a later month's sharing of tips and service charge. */
  byBranch?: Record<string, number>
}

const minutesIn = (worked: readonly WorkedDay[], month: string) =>
  worked
    .filter((w) => w.day.startsWith(month))
    .flatMap((w) => w.segments)
    .reduce((sum, [from, to]) => sum + to - from, 0)

/** A person's day as far as sharing a branch's money needs it. */
interface BranchDay {
  staffId: string
  day: string
  byBranch: Record<string, number>
}

function minutesByBranch(worked: readonly BranchDay[], month: string): Record<string, number> {
  const out: Record<string, number> = {}
  for (const w of worked) {
    if (!w.day.startsWith(month)) continue
    for (const [branch, minutes] of Object.entries(w.byBranch)) out[branch] = (out[branch] ?? 0) + minutes
  }
  return out
}

/** Branches that had a tip or service charge pool in a month. */
async function pooledBranches(ctx: Ctx, month: string, settings: PayrollSettings): Promise<Set<string>> {
  const sales = await ctx.tx
    .selectFrom('people.sale')
    .select(['branchId', 'serviceChargeFils', 'tipFils'])
    .where('businessDay', '>=', monthStart(month))
    .where('businessDay', '<=', monthEnd(month))
    .execute()
  return new Set(
    sales
      .filter(
        (s) =>
          (settings.serviceChargeShareBp > 0 && s.serviceChargeFils > 0) ||
          (settings.tipsThroughPayroll && s.tipFils > 0),
      )
      .map((s) => s.branchId),
  )
}

const lockPayroll = (ctx: Ctx) => ctx.lock('people.payroll')

export const rates = async (ctx: Ctx) =>
  ctx.tx
    .selectFrom('people.pay')
    .select(['staffId', 'fromDate', 'basicFils', 'housingFils', 'transportFils', 'otherFils'])
    .orderBy('fromDate')
    .orderBy('id')
    .execute()

async function advancesLeft(ctx: Ctx) {
  const advances = await ctx.tx
    .selectFrom('people.advance')
    .selectAll()
    .orderBy('paidOn')
    .orderBy('id')
    .execute()
  const repaid = await ctx.tx
    .selectFrom('people.advanceRepayment')
    .select(['advanceId', 'amountFils'])
    .execute()
  return advances.map((a) => ({
    ...a,
    leftFils:
      a.amountFils - repaid.filter((r) => r.advanceId === a.id).reduce((sum, r) => sum + r.amountFils, 0),
  }))
}

/** Everything about one month that the pay rules need, for all staff at once. */
export async function monthFacts(ctx: Ctx, month: string, settings: PayrollSettings) {
  const from = weekStart(monthStart(month))
  const to = monthEnd(month)
  const cal = await calendar(ctx, from, to)
  const recorded = (await punches(ctx, { from, to })).filter((p) => !p.voided)
  const byStaffDay = new Map<string, typeof recorded>()
  for (const p of recorded) {
    const key = `${p.staffId}/${p.day}`
    byStaffDay.set(key, [...(byStaffDay.get(key) ?? []), p])
  }
  const work = [...byStaffDay.values()].map((list) => {
    const first = list[0] as (typeof list)[number]
    return { staffId: first.staffId, day: first.day, ...workOfDay(first.day, list) }
  })
  const leave = await approvedLeave(ctx)
  const pay = await rates(ctx)
  const rules = labourRules(to)
  const input = (staff: StaffRow) => ({
    month,
    staff,
    rates: pay.filter((p) => p.staffId === staff.id) as PayRate[],
    worked: work.filter((w) => w.staffId === staff.id),
    leave: leave.filter((l) => l.staffId === staff.id),
    rules,
    holidays: new Set(cal.holidays.keys()),
    ramadan: cal.ramadan(month.slice(0, 4)),
    restDayRule: settings.restDayRule,
    holidayRule: settings.holidayRule,
    overtimeAfterMinutes: settings.overtimeAfterMinutes,
    limits: deductionLimits(to),
    pension: {
      uaeEmployeeBp: settings.pensionUaeEmployeeBp,
      uaeEmployerBp: settings.pensionUaeEmployerBp,
      gccEmployeeBp: settings.pensionGccEmployeeBp,
      gccEmployerBp: settings.pensionGccEmployerBp,
    },
    emirati: emiratiRules(to),
    serviceChargeFils: 0,
    tipsFils: 0,
    commissionFils: 0,
    adjustments: [],
    advances: [],
    correctionFils: 0,
    leaveOwedMilli: 0,
    previousProvisionFils: null,
  })
  return { work, input, leave }
}

/** What one branch has to share in a month, and who shares it with how much time. */
export function branchPool(
  here: readonly { serviceChargeFils: number; tipFils: number }[],
  branch: string,
  month: string,
  staff: readonly StaffRow[],
  work: readonly BranchDay[],
  settings: PayrollSettings,
  late: ReadonlyMap<string, Record<string, number>> = new Map(),
) {
  const total = (of: 'serviceChargeFils' | 'tipFils') => here.reduce((sum, s) => sum + s[of], 0)
  const collected = {
    serviceCharge: Math.max(0, total('serviceChargeFils')),
    tips: Math.max(0, total('tipFils')),
  }
  const charge = Math.max(0, applyRate(total('serviceChargeFils'), settings.serviceChargeShareBp))
  const tipPool = settings.tipsThroughPayroll ? collected.tips : 0
  const sharers: Sharer[] = staff.map((s) => ({
    staffId: s.id,
    points: s.tipPoints,
    minutes: Math.max(
      0,
      work
        .filter((w) => w.staffId === s.id && w.day.startsWith(month))
        .reduce((sum, w) => sum + (w.byBranch[branch] ?? 0), 0) + (late.get(s.id)?.[branch] ?? 0),
    ),
  }))
  return { collected, charge, tipPool, sharers }
}

/** Each person's part of the service charge and tips of the month, branch by branch. */
async function pools(
  ctx: Ctx,
  month: string,
  staff: StaffRow[],
  work: readonly BranchDay[],
  settings: PayrollSettings,
  /** Per person and branch: hours of a locked month that arrived late and count here. */
  late: ReadonlyMap<string, Record<string, number>>,
) {
  const sales = await ctx.tx
    .selectFrom('people.sale')
    .select(['branchId', 'userId', 'netFils', 'serviceChargeFils', 'tipFils', 'orderId'])
    .where('businessDay', '>=', monthStart(month))
    .where('businessDay', '<=', monthEnd(month))
    .execute()
  const service = new Map<string, number>()
  const tips = new Map<string, number>()
  let unshared = false
  const add = (map: Map<string, number>, key: string, amount: number) =>
    map.set(key, (map.get(key) ?? 0) + amount)
  // A delivery's tip belongs to its rider, all of it, and never enters the pool.
  const riders = await ridersOfOrders(ctx, [
    ...new Set(sales.flatMap((s) => (s.orderId && s.tipFils > 0 ? [s.orderId] : []))),
  ])
  const riderOf = (s: { orderId: string | null }) => (s.orderId ? riders.get(s.orderId) : undefined)
  let riderTipsApart = false
  if (settings.tipsThroughPayroll) {
    for (const sale of sales) {
      const rider = riderOf(sale)
      if (!rider || sale.tipFils <= 0) continue
      const person = rider.userId ? staff.find((s) => s.userId === rider.userId) : undefined
      if (person) add(tips, person.id, sale.tipFils)
      // A courier company's rider, or a driver with no staff file: it is still theirs, handed to them apart.
      else riderTipsApart = true
    }
  }
  const branches = new Set(sales.map((s) => s.branchId))
  for (const branch of branches) {
    const here = sales.filter((s) => s.branchId === branch)
    // A delivery's tip belongs to its rider, not to the pool.
    const { charge, tipPool, sharers } = branchPool(
      here.map((s) => (riderOf(s) ? { ...s, tipFils: 0 } : s)),
      branch,
      month,
      staff,
      work,
      settings,
      late,
    )
    for (const [pool, into] of [
      [charge, service],
      [tipPool, tips],
    ] as const) {
      const shared = sharePool(pool, sharers, settings.shareBy)
      if (shared === null) unshared = true
      else for (const [staffId, amount] of shared) add(into, staffId, amount)
    }
  }
  const commission = (s: StaffRow) =>
    s.userId
      ? Math.max(
          0,
          applyRate(
            Math.max(
              0,
              sales.filter((x) => x.userId === s.userId).reduce((sum, x) => sum + x.netFils, 0),
            ),
            s.commissionBp,
          ),
        )
      : 0
  return { service, tips, commission, unshared, riderTipsApart }
}

const summary = (
  p: {
    id: string
    month: string
    status: string
    dueOn: string
    paidOn: string | null
    grossFils: number
    deductionsFils: number
    netFils: number
  },
  staffCount: number,
): PayrollSummary => ({
  id: p.id,
  month: p.month,
  status: p.status as PayrollSummary['status'],
  dueOn: p.dueOn,
  paidOn: p.paidOn,
  staffCount,
  grossFils: p.grossFils,
  deductionsFils: p.deductionsFils,
  netFils: p.netFils,
})

export async function listPayrolls(ctx: Ctx): Promise<PayrollSummary[]> {
  requireEverywhere(ctx, 'people.run_payroll')
  const rows = await ctx.tx.selectFrom('people.payroll').selectAll().orderBy('month', 'desc').execute()
  const lines = await ctx.tx.selectFrom('people.payrollLine').select('payrollId').execute()
  return rows.map((r) => summary(r, lines.filter((l) => l.payrollId === r.id).length))
}

/** Works the month out from scratch and keeps it as a draft. */
export async function preparePayroll(ctx: Ctx, month: string): Promise<Payroll> {
  requireEverywhere(ctx, 'people.run_payroll')
  await lockPayroll(ctx)
  if (month > localDate(ctx.now).slice(0, 7)) throw invalid('month_ahead', 'This month has not started')
  const existing = await ctx.tx
    .selectFrom('people.payroll')
    .selectAll()
    .where('month', '=', month)
    .executeTakeFirst()
  if (existing && existing.status !== 'draft')
    throw conflict('month_closed', 'This month is already approved')
  const other = await ctx.tx
    .selectFrom('people.payroll')
    .select(['month', 'status'])
    .where('month', '<>', month)
    .where((eb) => eb.or([eb('status', '=', 'draft'), eb('month', '>', month)]))
    .orderBy('month')
    .executeTakeFirst()
  if (other?.status === 'draft' && other.month < month) {
    throw conflict('earlier_draft', 'Approve the earlier month first')
  }
  if (other && other.status !== 'draft' && other.month > month) {
    throw conflict('later_month', 'A later month is already approved')
  }
  const settings = await payrollSettings(ctx)
  const everyone = await allStaff(ctx)
  const staff = everyone.filter((s) => employedDays(month, s).length > 0)
  const facts = await monthFacts(ctx, month, settings)
  const adjustments = await ctx.tx
    .selectFrom('people.adjustment')
    .selectAll()
    .where('month', '=', month)
    .orderBy('id')
    .execute()
  const advances = (await advancesLeft(ctx)).filter((a) => a.leftFils > 0 && a.paidOn <= monthEnd(month))

  // Approved months shortly before this one: hours or leave that reached us since are put right here.
  const before = previousMonth(month)
  const recent = [before, previousMonth(before), previousMonth(previousMonth(before))]
  const approved = await ctx.tx
    .selectFrom('people.payrollLine as l')
    .innerJoin('people.payroll as p', 'p.id', 'l.payrollId')
    .select([
      'p.month',
      'l.staffId',
      'l.provisionFils',
      'l.variableFils',
      'l.workedMinutes',
      'l.corrections',
      'l.branchMinutes',
    ])
    .where('p.month', '<', month)
    .where('p.status', '<>', 'draft')
    .execute()
  const settled = approved.flatMap((l) => l.corrections as Correction[])
  const earlier = []
  for (const closed of recent) {
    const closedLines = approved.filter((l) => l.month === closed)
    if (closedLines.length === 0) continue
    earlier.push({
      month: closed,
      lines: closedLines,
      facts: await monthFacts(ctx, closed, settings),
      pooled: await pooledBranches(ctx, closed, settings),
    })
  }

  // Hours of a locked month that arrived since, branch by branch. They count in this month's sharing.
  // A branch without a pool this month keeps its late hours for a later one.
  const pooledNow = await pooledBranches(ctx, month, settings)
  const lateShares = new Map<string, Record<string, number>>()
  const carried = new Map<string, Record<string, number>>()
  for (const closed of earlier) {
    for (const line of closed.lines) {
      const known = line.branchMinutes as Record<string, number> | null
      if (!known) continue
      const now = minutesByBranch(
        closed.facts.work.filter((w) => w.staffId === line.staffId),
        closed.month,
      )
      const done = settled.filter((c) => c.month === closed.month && c.staffId === line.staffId)
      const byBranch: Record<string, number> = {}
      for (const branch of closed.pooled) {
        if (!pooledNow.has(branch)) continue
        const before = (known[branch] ?? 0) + done.reduce((sum, c) => sum + (c.byBranch?.[branch] ?? 0), 0)
        const minutes = (now[branch] ?? 0) - before
        if (minutes !== 0) byBranch[branch] = minutes
      }
      if (Object.keys(byBranch).length === 0) continue
      carried.set(`${closed.month}/${line.staffId}`, byBranch)
      const total = lateShares.get(line.staffId) ?? {}
      for (const [branch, minutes] of Object.entries(byBranch)) total[branch] = (total[branch] ?? 0) + minutes
      lateShares.set(line.staffId, total)
    }
  }
  const shared = await pools(ctx, month, staff, facts.work, settings, lateShares)

  // Published shifts already past, with no punches and no leave.
  const today = localDate(ctx.now)
  const shifts = await ctx.tx
    .selectFrom('people.shift')
    .select(['staffId', 'day'])
    .where('day', '>=', monthStart(month))
    .where('day', '<=', monthEnd(month))
    .where('day', '<', today)
    .where('publishedAt', 'is not', null)
    .execute()

  const warnings: PayWarning[] = []
  if (shared.unshared) warnings.push({ staffId: null, code: 'pool_not_shared' })
  if (shared.riderTipsApart) warnings.push({ staffId: null, code: 'rider_tips_apart' })
  const lines: {
    person: StaffRow
    result: LineResult
    workedMinutes: number
    branchMinutes: Record<string, number>
    corrections: Correction[]
  }[] = []
  for (const person of staff) {
    const base = facts.input(person)
    const previous = approved.find((l) => l.staffId === person.id && l.month === before)
    const corrections: Correction[] = []
    for (const closed of earlier) {
      const line = closed.lines.find((l) => l.staffId === person.id)
      if (!line) continue
      const input = closed.facts.input(person) as LineInput
      const done = settled.filter((c) => c.month === closed.month && c.staffId === person.id)
      const amountFils =
        variableItems(input).reduce((sum, i) => sum + i.amountFils, 0) -
        line.variableFils -
        done.reduce((sum, c) => sum + c.amountFils, 0)
      const minutes =
        minutesIn(input.worked, closed.month) -
        line.workedMinutes -
        done.reduce((sum, c) => sum + c.minutes, 0)
      const byBranch = carried.get(`${closed.month}/${person.id}`)
      if (amountFils === 0 && minutes === 0 && !byBranch) continue
      corrections.push({
        month: closed.month,
        staffId: person.id,
        amountFils,
        minutes,
        ...(byBranch ? { byBranch } : {}),
      })
      warnings.push({ staffId: person.id, code: 'late_hours', month: closed.month, minutes })
    }
    const correctionFils = corrections.reduce((sum, c) => sum + c.amountFils, 0)
    const leaving = !!person.endDate && person.endDate.startsWith(month)
    const leaveOwedMilli = leaving ? Math.max(0, await leaveOwed(ctx, person, person.endDate as string)) : 0
    const result = payLine({
      ...base,
      serviceChargeFils: shared.service.get(person.id) ?? 0,
      tipsFils: shared.tips.get(person.id) ?? 0,
      commissionFils: shared.commission(person),
      adjustments: adjustments
        .filter((a) => a.staffId === person.id)
        .map((a) => ({ kind: a.kind as ItemKind, amountFils: a.amountFils, note: a.note })),
      advances: advances
        .filter((a) => a.staffId === person.id)
        .map((a) => ({
          id: a.id,
          leftFils: a.leftFils,
          instalmentFils: Number(roundDiv(BigInt(a.amountFils), BigInt(a.months))),
        })),
      correctionFils,
      leaveOwedMilli,
      previousProvisionFils: previous?.provisionFils ?? null,
    })
    for (const w of result.warnings) warnings.push({ staffId: person.id, ...w })
    const mine = facts.work.filter((w) => w.staffId === person.id && w.day.startsWith(month))
    const missing = mine.filter((w) => w.incomplete && w.day < today).length
    if (missing) warnings.push({ staffId: person.id, code: 'missing_punch', days: missing })
    const absent = new Set(
      shifts
        .filter(
          (s) =>
            s.staffId === person.id &&
            !mine.some((w) => w.day === s.day) &&
            !facts.leave.some((l) => l.staffId === person.id && l.from <= s.day && l.to >= s.day),
        )
        .map((s) => s.day),
    ).size
    if (absent) warnings.push({ staffId: person.id, code: 'absent_days', days: absent })
    lines.push({
      person,
      result,
      workedMinutes: minutesIn(base.worked, month),
      branchMinutes: minutesByBranch(
        facts.work.filter((w) => w.staffId === person.id),
        month,
      ),
      corrections,
    })
  }

  const total = (pick: (r: (typeof lines)[number]['result']) => number) =>
    lines.reduce((sum, l) => sum + pick(l.result), 0)
  const values = {
    status: 'draft' as const,
    dueOn: dueOn(month),
    grossFils: total((r) => r.grossFils),
    deductionsFils: total((r) => r.deductionsFils),
    netFils: total((r) => r.netFils),
    gratuityFils: total((r) => r.gratuityChangeFils),
    employerPensionFils: total((r) => r.employerPensionFils),
    warnings: json(warnings),
  }
  const id = existing?.id ?? ctx.newId()
  await ctx.tx
    .insertInto('people.payroll')
    .values({ id, companyId: ctx.companyId, month, ...values })
    .onConflict((c) => c.columns(['companyId', 'month']).doUpdateSet(values))
    .execute()
  await ctx.tx.deleteFrom('people.payrollLine').where('payrollId', '=', id).execute()
  if (lines.length) {
    await ctx.tx
      .insertInto('people.payrollLine')
      .values(
        lines.map(({ person, result, workedMinutes, branchMinutes, corrections }) => ({
          workedMinutes,
          branchMinutes: json(branchMinutes),
          corrections: json(corrections),
          id: ctx.newId(),
          companyId: ctx.companyId,
          payrollId: id,
          staffId: person.id,
          costBranchId: person.homeBranchId,
          earnings: json(result.earnings),
          deductions: json(result.deductions),
          grossFils: result.grossFils,
          deductionsFils: result.deductionsFils,
          netFils: result.netFils,
          provisionFils: result.provisionFils,
          variableFils: result.variableFils,
          advanceTaken: json(result.advanceTaken),
        })),
      )
      .execute()
  }
  await ctx.audit('people.payroll_prepared', { entity: 'payroll', entityId: id, details: { month } })
  await ctx.live('people.payroll', { id, branchId: null })
  return getPayroll(ctx, id)
}

async function leaveOwed(ctx: Ctx, staff: StaffRow, lastDay: string): Promise<number> {
  const leave = await approvedLeave(ctx, staff.id)
  const adjustments = await ctx.tx
    .selectFrom('people.leaveAdjustment')
    .select('daysMilli')
    .where('staffId', '=', staff.id)
    .execute()
  return annualBalanceMilli({
    start: staff.startDate,
    on: lastDay,
    leave,
    adjustmentsMilli: adjustments.reduce((sum, a) => sum + a.daysMilli, 0),
    rules: labourRules(lastDay),
  })
}

const payrollRow = async (ctx: Ctx, id: string, lock = false) => {
  let query = ctx.tx.selectFrom('people.payroll').selectAll().where('id', '=', id)
  if (lock) query = query.forUpdate()
  const row = await query.executeTakeFirst()
  if (!row) throw notFound('Payroll')
  return row
}

async function linesOf(ctx: Ctx, payrollId: string): Promise<PayLine[]> {
  const rows = await ctx.tx
    .selectFrom('people.payrollLine as l')
    .innerJoin('people.staff as s', 's.id', 'l.staffId')
    .select([
      'l.staffId',
      's.name',
      's.nameAr',
      'l.earnings',
      'l.deductions',
      'l.grossFils',
      'l.deductionsFils',
      'l.netFils',
    ])
    .where('l.payrollId', '=', payrollId)
    .orderBy('s.name')
    .orderBy('s.id')
    .execute()
  return rows.map((r) => ({ ...r, earnings: r.earnings as PayItem[], deductions: r.deductions as PayItem[] }))
}

const byKind = (line: PayLine) => {
  const sums = new Map<ItemKind, number>()
  for (const item of [...line.earnings, ...line.deductions]) {
    sums.set(item.kind, (sums.get(item.kind) ?? 0) + item.amountFils)
  }
  return sums
}

/** What differs from the month before, person by person, so nothing is approved unnoticed. */
export function changesSince(before: PayLine[], now: PayLine[]): PayChange[] {
  if (before.length === 0) return []
  const out: PayChange[] = []
  for (const line of now) {
    const old = before.find((l) => l.staffId === line.staffId)
    const who = { staffId: line.staffId, name: line.name, nameAr: line.nameAr }
    if (!old) {
      out.push({ ...who, kind: 'joined', beforeFils: 0, nowFils: line.netFils })
      continue
    }
    const was = byKind(old)
    const is = byKind(line)
    for (const kind of new Set([...was.keys(), ...is.keys()])) {
      const a = was.get(kind) ?? 0
      const b = is.get(kind) ?? 0
      if (a !== b) out.push({ ...who, kind, beforeFils: a, nowFils: b })
    }
  }
  for (const old of before) {
    if (!now.some((l) => l.staffId === old.staffId)) {
      out.push({
        staffId: old.staffId,
        name: old.name,
        nameAr: old.nameAr,
        kind: 'left',
        beforeFils: old.netFils,
        nowFils: 0,
      })
    }
  }
  return out
}

const transfersOf = (ctx: Ctx, payrollId: string) =>
  ctx.tx
    .selectFrom('people.wageTransfer')
    .select(['staffId', 'amountFils', 'paidOn'])
    .where('payrollId', '=', payrollId)
    .execute()

/** Where the wages of an approved month stand today. */
export async function standingOf(
  ctx: Ctx,
  payroll: { id: string; dueOn: string },
  lines: readonly { staffId: string; netFils: number }[],
): Promise<WageStanding> {
  const moved = await transfersOf(ctx, payroll.id)
  return wageStanding(
    payroll.dueOn,
    localDate(ctx.now),
    lines.map((l) => ({
      staffId: l.staffId,
      netFils: l.netFils,
      transfers: moved.filter((m) => m.staffId === l.staffId),
    })),
    wageDueRules(payroll.dueOn),
  )
}

export async function getPayroll(ctx: Ctx, id: string): Promise<Payroll> {
  requireEverywhere(ctx, 'people.run_payroll')
  const row = await payrollRow(ctx, id)
  const lines = await linesOf(ctx, id)
  const previous = await ctx.tx
    .selectFrom('people.payroll')
    .select('id')
    .where('month', '=', previousMonth(row.month))
    .executeTakeFirst()
  await ctx.audit('people.payroll_opened', { entity: 'payroll', entityId: id, details: { month: row.month } })
  return {
    ...summary(row, lines.length),
    gratuityFils: row.gratuityFils,
    employerPensionFils: row.employerPensionFils,
    lines,
    changes: previous ? changesSince(await linesOf(ctx, previous.id), lines) : [],
    warnings: row.warnings as PayWarning[],
    wages: row.status === 'draft' ? null : await standingOf(ctx, row, lines),
  }
}

async function netByPerson(ctx: Ctx, payrollId: string): Promise<string> {
  const rows = await ctx.tx
    .selectFrom('people.payrollLine')
    .select(['staffId', 'netFils'])
    .where('payrollId', '=', payrollId)
    .orderBy('staffId')
    .execute()
  return JSON.stringify(rows)
}

export async function approvePayroll(ctx: Ctx, id: string, seenNetFils: number) {
  requireEverywhere(ctx, 'people.approve_payroll')
  await lockPayroll(ctx)
  const { status, month } = await payrollRow(ctx, id, true)
  if (status !== 'draft') throw conflict('month_closed', 'This month is already approved')
  const seen = await netByPerson(ctx, id)
  // Worked out again, so that nothing added after the draft is left out for good.
  await preparePayroll(ctx, month)
  const row = await payrollRow(ctx, id)
  // A different split between people is a change too, even when the total stays the same.
  if (row.netFils !== seenNetFils || (await netByPerson(ctx, id)) !== seen) {
    throw conflict(
      'payroll_changed',
      'Something changed since this draft was worked out. Work it out again and check it.',
    )
  }
  const lines = await ctx.tx
    .selectFrom('people.payrollLine')
    .selectAll()
    .where('payrollId', '=', id)
    .execute()
  if (lines.length === 0) throw invalid('payroll_empty', 'There is nobody to pay in this month')
  for (const line of lines) {
    for (const taken of line.advanceTaken as { id: string; amountFils: number }[]) {
      await ctx.tx
        .insertInto('people.advanceRepayment')
        .values({
          id: ctx.newId(),
          companyId: ctx.companyId,
          advanceId: taken.id,
          payrollId: id,
          amountFils: taken.amountFils,
        })
        .execute()
    }
  }
  await ctx.tx
    .updateTable('people.payroll')
    .set({ status: 'approved', approvedAt: ctx.now.toISOString(), approvedBy: ctx.actor.id })
    .where('id', '=', id)
    .execute()
  const branches = new Map<string | null, number>()
  let tipsFils = 0
  let advancesRepaidFils = 0
  let employeePensionFils = 0
  const sumOf = (items: unknown, kind: string) =>
    (items as PayItem[]).filter((i) => i.kind === kind).reduce((sum, i) => sum + i.amountFils, 0)
  for (const line of lines) {
    branches.set(line.costBranchId, (branches.get(line.costBranchId) ?? 0) + line.grossFils)
    tipsFils += sumOf(line.earnings, 'tips')
    advancesRepaidFils += sumOf(line.deductions, 'advance')
    employeePensionFils += sumOf(line.deductions, 'pension')
  }
  await ctx.emit('people.payroll_approved', {
    payrollId: id,
    month: row.month,
    grossFils: row.grossFils,
    deductionsFils: row.deductionsFils,
    netFils: row.netFils,
    gratuityFils: row.gratuityFils,
    employerPensionFils: row.employerPensionFils,
    byBranch: [...branches].map(([branchId, grossFils]) => ({ branchId, grossFils })),
    dueOn: row.dueOn,
    tipsFils,
    advancesRepaidFils,
    employeePensionFils,
  })
  await ctx.audit('people.payroll_approved', {
    entity: 'payroll',
    entityId: id,
    details: { month: row.month, netFils: row.netFils, people: lines.length },
  })
  for (const person of await allStaff(ctx)) {
    if (person.userId && lines.some((l) => l.staffId === person.id)) {
      await ctx.notify({
        kind: 'people.payslip_ready',
        userId: person.userId,
        params: { month: row.month },
        link: '/my',
      })
    }
  }
  await ctx.live('people.payroll', { id, branchId: null })
  return { ok: true as const }
}

async function approvedPayroll(ctx: Ctx, id: string, paidOn: string) {
  requireEverywhere(ctx, 'people.approve_payroll')
  await lockPayroll(ctx)
  const row = await payrollRow(ctx, id, true)
  if (row.status !== 'approved')
    throw conflict('not_approved_yet', 'Only an approved payroll can be marked paid')
  if (paidOn > localDate(ctx.now)) throw invalid('date_ahead', 'This date has not come yet')
  return row
}

const addTransfers = (
  ctx: Ctx,
  payrollId: string,
  paidOn: string,
  lines: readonly { staffId: string; amountFils: number }[],
) =>
  ctx.tx
    .insertInto('people.wageTransfer')
    .values(
      lines.map((l) => ({
        id: ctx.newId(),
        companyId: ctx.companyId,
        payrollId,
        staffId: l.staffId,
        amountFils: l.amountFils,
        paidOn,
        recordedBy: ctx.actor.id,
      })),
    )
    .execute()

/** The whole month is out: the books and the reminders hear it once. */
async function settle(ctx: Ctx, row: { id: string; month: string; netFils: number }, paidOn: string) {
  await ctx.tx
    .updateTable('people.payroll')
    .set({ status: 'paid', paidOn })
    .where('id', '=', row.id)
    .execute()
  await ctx.emit('people.payroll_paid', { payrollId: row.id, paidOn, netFils: row.netFils })
  await ctx.audit('people.payroll_paid', {
    entity: 'payroll',
    entityId: row.id,
    details: { month: row.month, paidOn },
  })
}

/** Everything still owed was moved on this day. */
export async function markPaid(ctx: Ctx, id: string, paidOn: string) {
  const row = await approvedPayroll(ctx, id, paidOn)
  const { short } = await standingOf(ctx, row, await linesOf(ctx, id))
  if (short.length) {
    await addTransfers(
      ctx,
      id,
      paidOn,
      short.map((s) => ({ staffId: s.staffId, amountFils: s.shortFils })),
    )
  }
  await settle(ctx, row, paidOn)
  await ctx.live('people.payroll', { id, branchId: null })
  return { ok: true as const }
}

/** What the bank moved to some people. The month counts as paid once nobody is short. */
export async function recordTransfers(ctx: Ctx, id: string, input: WageTransfersInput) {
  const row = await approvedPayroll(ctx, id, input.paidOn)
  const lines = await linesOf(ctx, id)
  const before = await standingOf(ctx, row, lines)
  const seen = new Set<string>()
  for (const line of input.lines) {
    const owed = before.short.find((s) => s.staffId === line.staffId)?.shortFils ?? 0
    // Also stops the same list from being entered twice.
    if (seen.has(line.staffId) || line.amountFils > owed) {
      throw invalid('transfer_too_much', 'This is more than the person is still owed')
    }
    seen.add(line.staffId)
  }
  await addTransfers(ctx, id, input.paidOn, input.lines)
  await ctx.audit('people.wages_transferred', {
    entity: 'payroll',
    entityId: id,
    details: { month: row.month, paidOn: input.paidOn, people: input.lines.length },
  })
  if ((await standingOf(ctx, row, lines)).short.length === 0) await settle(ctx, row, input.paidOn)
  await ctx.live('people.payroll', { id, branchId: null })
  return { ok: true as const }
}

const sumOfKinds = (items: unknown, kinds: readonly ItemKind[]): number =>
  (items as PayItem[]).filter((i) => kinds.includes(i.kind)).reduce((sum, i) => sum + i.amountFils, 0)

export async function makeWageFile(ctx: Ctx, id: string): Promise<WageFile> {
  requireEverywhere(ctx, 'people.run_payroll')
  const row = await payrollRow(ctx, id)
  if (row.status === 'draft') throw conflict('not_approved_yet', 'Approve the payroll first')
  const settings = await payrollSettings(ctx)
  const lines = await linesOf(ctx, id)
  const staff = await allStaff(ctx)
  const banks = await Promise.all(
    (await ctx.tx.selectFrom('people.bank').selectAll().execute()).map(async (b) => {
      const [labourPersonId, iban, salaryCardNo] = await unsealEach(ctx, [
        b.labourPersonIdSealed,
        b.ibanSealed,
        b.salaryCardSealed,
      ])
      return { staffId: b.staffId, routingCode: b.routingCode, labourPersonId, iban, salaryCardNo }
    }),
  )
  const fixed = new Set<ItemKind>([
    'basic',
    'housing',
    'transport',
    'other_allowance',
    'unpaid_days',
    'sick_half',
  ])
  const file = wageFile(
    {
      employerId: settings.employerId,
      routingCode: settings.employerRoutingCode,
      reference: settings.employerReference,
    },
    lines.map((line) => {
      const person = staff.find((s) => s.id === line.staffId) as StaffRow
      const bank = banks.find((b) => b.staffId === line.staffId)
      const days = employedDays(row.month, person)
      const salary = line.earnings.filter((i) => fixed.has(i.kind)).reduce((sum, i) => sum + i.amountFils, 0)
      const fixedFils = Math.max(0, Math.min(salary, line.netFils))
      return {
        staffId: line.staffId,
        name: line.name,
        personId: bank?.labourPersonId ?? null,
        routingCode: bank?.routingCode ?? null,
        account: bank?.iban ?? bank?.salaryCardNo ?? null,
        startDate: days[0] ?? monthStart(row.month),
        endDate: days.at(-1) ?? monthEnd(row.month),
        days: days.length,
        fixedFils,
        variableFils: line.netFils - fixedFils,
        overtimeFils: sumOfKinds(line.earnings, ['overtime', 'night_overtime', 'rest_day', 'holiday']),
        leaveFils: sumOfKinds(line.earnings, ['leave_payout']),
        unpaidDays: line.earnings.find((i) => i.kind === 'unpaid_days')?.days ?? 0,
      }
    }),
    row.month,
    ctx.now,
    {
      variableRecords: settings.wpsVariableRecords,
      separator: settings.wpsSeparator,
      controlFirst: settings.wpsControlFirst,
      amounts: settings.wpsAmounts,
    },
  )
  if (file.content) {
    await ctx.audit('people.wage_file_made', {
      entity: 'payroll',
      entityId: id,
      details: { month: row.month },
    })
  }
  return file
}

async function payslipsWhere(ctx: Ctx, staff: StaffRow, payrollId?: string): Promise<Payslip[]> {
  let query = ctx.tx
    .selectFrom('people.payrollLine as l')
    .innerJoin('people.payroll as p', 'p.id', 'l.payrollId')
    .select([
      'p.id as payrollId',
      'p.month',
      'p.paidOn',
      'l.earnings',
      'l.deductions',
      'l.grossFils',
      'l.deductionsFils',
      'l.netFils',
    ])
    .where('l.staffId', '=', staff.id)
    .where('p.status', '<>', 'draft')
    .orderBy('p.month', 'desc')
  if (payrollId) query = query.where('p.id', '=', payrollId)
  const company = await getCompany(ctx)
  return (await query.execute()).map((r) => ({
    ...r,
    earnings: r.earnings as PayItem[],
    deductions: r.deductions as PayItem[],
    staffId: staff.id,
    name: staff.name,
    nameAr: staff.nameAr,
    job: staff.job as Job,
    companyName: company.legalName,
  }))
}

export async function myPayslips(ctx: Ctx): Promise<Payslip[]> {
  const me = await myStaff(ctx)
  return me ? payslipsWhere(ctx, me) : []
}

export async function payslip(ctx: Ctx, payrollId: string, staffId: string): Promise<Payslip> {
  const me = await myStaff(ctx)
  let staff = me?.id === staffId ? me : null
  if (!staff) {
    // Someone else's payslip: payroll people only, and it is logged.
    if (!ctx.can('people.run_payroll')) throw notFound('Payslip')
    requireEverywhere(ctx, 'people.run_payroll')
    staff = await requireStaff(ctx, staffId, 'people.run_payroll')
    await ctx.audit('people.payslip_opened', {
      entity: 'staff',
      entityId: staffId,
      details: { name: staff.name },
    })
  }
  const [found] = await payslipsWhere(ctx, staff, payrollId)
  if (!found) throw notFound('Payslip')
  return found
}

/* ---------- Bonuses, deductions and advances ---------- */

async function openMonth(ctx: Ctx, month: string) {
  await lockPayroll(ctx)
  const closed = await ctx.tx
    .selectFrom('people.payroll')
    .select('id')
    .where('month', '>=', month)
    .where('status', '<>', 'draft')
    .executeTakeFirst()
  if (closed) throw conflict('month_closed', 'This month is already approved. Add it to the next one.')
}

export async function listAdjustments(ctx: Ctx, month: string): Promise<Adjustment[]> {
  requireEverywhere(ctx, 'people.run_payroll')
  const rows = await ctx.tx
    .selectFrom('people.adjustment as a')
    .innerJoin('people.staff as s', 's.id', 'a.staffId')
    .select(['a.id', 'a.staffId', 'a.month', 'a.kind', 'a.amountFils', 'a.note', 's.name', 's.nameAr'])
    .where('a.month', '=', month)
    .orderBy('a.id')
    .execute()
  return rows.map((r) => ({ ...r, kind: r.kind as Adjustment['kind'] }))
}

export async function addAdjustment(ctx: Ctx, input: AdjustmentInput) {
  requireEverywhere(ctx, 'people.run_payroll')
  const staff = await requireStaff(ctx, input.staffId, 'people.run_payroll')
  refuseOwn(ctx, staff)
  await openMonth(ctx, input.month)
  await ctx.tx
    .insertInto('people.adjustment')
    .values({ id: ctx.newId(), companyId: ctx.companyId, ...input })
    .execute()
  await ctx.audit('people.adjustment_added', {
    entity: 'staff',
    entityId: staff.id,
    details: { name: staff.name, ...input },
  })
  await ctx.live('people.payroll', { branchId: null })
  return { ok: true as const }
}

export async function removeAdjustment(ctx: Ctx, id: string) {
  requireEverywhere(ctx, 'people.run_payroll')
  const row = await ctx.tx.selectFrom('people.adjustment').selectAll().where('id', '=', id).executeTakeFirst()
  if (!row) throw notFound('Item')
  await openMonth(ctx, row.month)
  await ctx.tx.deleteFrom('people.adjustment').where('id', '=', id).execute()
  await ctx.audit('people.adjustment_removed', {
    entity: 'staff',
    entityId: row.staffId,
    details: { month: row.month, kind: row.kind, amountFils: row.amountFils },
  })
  await ctx.live('people.payroll', { branchId: null })
  return { ok: true as const }
}

export async function listAdvances(ctx: Ctx): Promise<Advance[]> {
  const staff = await staffFor(ctx, 'people.view_pay')
  const rows = await advancesLeft(ctx)
  await ctx.audit('people.advances_opened')
  return rows.toReversed().flatMap((a) => {
    const person = staff.find((s) => s.id === a.staffId)
    return person
      ? [
          {
            id: a.id,
            staffId: a.staffId,
            name: person.name,
            nameAr: person.nameAr,
            amountFils: a.amountFils,
            paidOn: a.paidOn,
            months: a.months,
            leftFils: a.leftFils,
          },
        ]
      : []
  })
}

export async function giveAdvance(ctx: Ctx, input: AdvanceInput) {
  const staff = await requireStaff(ctx, input.staffId, 'people.manage_pay')
  refuseOwn(ctx, staff)
  await lockPayroll(ctx)
  if (input.paidOn > localDate(ctx.now)) throw invalid('date_ahead', 'This date has not come yet')
  if (staff.endDate && staff.endDate < input.paidOn)
    throw invalid('not_employed', 'This staff file has ended')
  const id = ctx.newId()
  await ctx.tx
    .insertInto('people.advance')
    .values({ id, companyId: ctx.companyId, ...input })
    .execute()
  await ctx.emit('people.advance_paid', {
    advanceId: id,
    staffId: staff.id,
    amountFils: input.amountFils,
    paidOn: input.paidOn,
    branchId: staff.homeBranchId,
  })
  await ctx.audit('people.advance_paid', {
    entity: 'staff',
    entityId: staff.id,
    details: { name: staff.name, amountFils: input.amountFils },
  })
  await ctx.live('people.payroll', { branchId: null })
  return { ok: true as const }
}

/* ---------- Leaving ---------- */

export async function settlement(ctx: Ctx, staffId: string, lastDay: string): Promise<Settlement> {
  const staff = await requireStaff(ctx, staffId, 'people.view_pay')
  if (lastDay < staff.startDate) throw invalid('before_start', 'The last day is before the start date')
  const pay = (await rates(ctx)).filter((p) => p.staffId === staffId)
  const rate = rateOn(pay, lastDay)
  if (!rate) throw invalid('no_pay', 'Set this person’s pay first')
  const rules = labourRules(lastDay)
  const leave = await approvedLeave(ctx, staffId)
  const unpaidDays = unpaidDaysUntil({ staff, leave, rules }, lastDay)
  const end = gratuity({
    start: staff.startDate,
    lastDay,
    basicFils: rate.basicFils,
    wageFils: wageOf(rate),
    unpaidDays,
    partTime: staff.contractType === 'part_time',
    weeklyHours: staff.weeklyHours,
    rules,
  })
  const leaveMilli = Math.max(0, await leaveOwed(ctx, staff, lastDay))
  const advances = (await advancesLeft(ctx)).filter((a) => a.staffId === staffId)
  await ctx.audit('people.settlement_opened', {
    entity: 'staff',
    entityId: staffId,
    details: { name: staff.name },
  })
  return {
    staffId,
    lastDay,
    serviceDays: end.days,
    unpaidDays,
    basicFils: rate.basicFils,
    gratuityFils: end.payableFils,
    leaveMilli,
    leaveFils: Number(
      roundDiv(BigInt(rate.basicFils) * BigInt(leaveMilli), BigInt(rules.dayDivisor) * 1000n),
    ),
    advanceFils: advances.reduce((sum, a) => sum + a.leftFils, 0),
    payBy: addDays(lastDay, rules.finalPayWithinDays),
  }
}

export async function endEmployment(ctx: Ctx, staffId: string, input: { lastDay: string; reason: string }) {
  const staff = await requireStaff(ctx, staffId, 'people.manage_pay')
  await openMonth(ctx, input.lastDay.slice(0, 7))
  const result = await settlement(ctx, staffId, input.lastDay)
  await ctx.tx
    .updateTable('people.staff')
    .set({ endDate: input.lastDay, endReason: input.reason })
    .where('id', '=', staffId)
    .execute()
  await ctx.tx
    .updateTable('people.shift')
    .set({ staffId: null, publishedAt: null })
    .where('staffId', '=', staffId)
    .where('day', '>', input.lastDay)
    .execute()
  await ctx.emit('people.certificates_changed', { staffIds: [staffId] })
  await ctx.audit('people.staff_left', {
    entity: 'staff',
    entityId: staffId,
    details: { name: staff.name, lastDay: input.lastDay, reason: input.reason },
  })
  await ctx.live('people', { id: staffId, branchId: null })
  return result
}

/** The month whose wages are due next, and whether they are paid. Used for reminders. */
export async function unpaidMonth(ctx: Ctx, month: string): Promise<boolean> {
  const row = await ctx.tx
    .selectFrom('people.payroll')
    .select('status')
    .where('month', '=', month)
    .executeTakeFirst()
  if (row?.status === 'paid') return false
  const staff = await allStaff(ctx)
  return staff.some((s) => employedDays(month, s).length > 0)
}
