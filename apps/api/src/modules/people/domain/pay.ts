import type { ItemKind, PayItem, PayWarning } from '@mubinflow/contracts'
import { addDays, type Fils, roundDiv } from '@mubinflow/core'
import type { DeductionLimits, EmiratiRules, LabourRules } from '@mubinflow/uae-rules'
import { gratuity } from './gratuity.ts'
import { type LeaveSpan, paidShares } from './leave.ts'
import { datesBetween, minutesInWindow, monthEnd, monthStart, weekday, weekStart } from './time.ts'

export interface PayRate {
  fromDate: string
  basicFils: Fils
  housingFils: Fils
  transportFils: Fils
  otherFils: Fils
}

export interface PayStaff {
  startDate: string
  endDate: string | null
  contractType: string
  weeklyHours: number
  dailyHours: number
  restDay: number
  shiftWorker: boolean
  nationality: string | null
}

export interface WorkedDay {
  day: string
  /** Stretches of work in minutes of that day. */
  segments: [number, number][]
}

export interface DayRules {
  rules: LabourRules
  holidays: ReadonlySet<string>
  ramadan: { from: string; to: string } | null
  restDayRule: 'pay' | 'day_off'
  holidayRule: 'pay' | 'day_off'
  overtimeAfterMinutes: number
}

export const rateOn = (rates: readonly PayRate[], day: string): PayRate | undefined =>
  [...rates].sort((a, b) => a.fromDate.localeCompare(b.fromDate)).findLast((r) => r.fromDate <= day)

export const wageOf = (r: PayRate): Fils => r.basicFils + r.housingFils + r.transportFils + r.otherFils

export const isRamadan = (day: string, ramadan: DayRules['ramadan']): boolean =>
  !!ramadan && day >= ramadan.from && day <= ramadan.to

/** The normal working day of this person on this date, in minutes. */
export function normalMinutes(staff: PayStaff, day: string, context: DayRules): number {
  const usual = Math.min(staff.dailyHours * 60, context.rules.dailyMinutes)
  return isRamadan(day, context.ramadan) ? Math.max(0, usual - context.rules.ramadanReductionMinutes) : usual
}

/** The last `minutes` of a day's work, which is where its extra time lies. */
function tail(segments: readonly [number, number][], minutes: number): [number, number][] {
  const out: [number, number][] = []
  let left = minutes
  for (let i = segments.length - 1; i >= 0 && left > 0; i--) {
    const [from, to] = segments[i] as [number, number]
    const take = Math.min(left, to - from)
    out.unshift([to - take, to])
    left -= take
  }
  return out
}

export interface Extra {
  overtimeMinutes: number
  nightOvertimeMinutes: number
  restDays: number
  holidays: number
}

/**
 * Extra time in a month from the hours actually worked: past the normal day, past 48 hours in a week,
 * and work on a rest day or public holiday. Days of the week before the month belong in `worked` too.
 */
export function extraTime(
  month: string,
  staff: PayStaff,
  worked: readonly WorkedDay[],
  context: DayRules,
): Extra {
  const { rules } = context
  const extra: Extra = { overtimeMinutes: 0, nightOvertimeMinutes: 0, restDays: 0, holidays: 0 }
  const weekNormal = new Map<string, number>()
  for (const { day, segments } of [...worked].sort((a, b) => a.day.localeCompare(b.day))) {
    const minutes = segments.reduce((sum, [from, to]) => sum + to - from, 0)
    if (minutes <= 0) continue
    const inMonth = day.startsWith(month)
    const holiday = context.holidays.has(day)
    const rest = weekday(day) === staff.restDay
    const normal = normalMinutes(staff, day, context)
    let over = Math.max(0, minutes - normal)
    if (holiday || rest) {
      if (inMonth && holiday && context.holidayRule === 'pay') extra.holidays += 1
      else if (inMonth && rest && !holiday && context.restDayRule === 'pay') extra.restDays += 1
    } else {
      const week = weekStart(day)
      const ramadanCut = isRamadan(day, context.ramadan) ? 6 * rules.ramadanReductionMinutes : 0
      const limit = rules.weeklyMinutes - ramadanCut
      const before = weekNormal.get(week) ?? 0
      const counted = Math.min(minutes, normal)
      over += Math.max(0, Math.min(counted, before + counted - limit))
      weekNormal.set(week, before + counted)
    }
    if (!inMonth || over < context.overtimeAfterMinutes || over === 0) continue
    const night = staff.shiftWorker
      ? 0
      : tail(segments, over).reduce((sum, s) => sum + minutesInWindow(s, rules.nightFrom, rules.nightTo), 0)
    extra.nightOvertimeMinutes += night
    extra.overtimeMinutes += over - night
  }
  return extra
}

export interface LineInput extends DayRules {
  month: string
  staff: PayStaff
  rates: readonly PayRate[]
  worked: readonly WorkedDay[]
  /** All approved leave ever, so sick days are counted across months. */
  leave: readonly LeaveSpan[]
  limits: DeductionLimits
  pension: {
    uaeEmployeeBp: number | null
    uaeEmployerBp: number | null
    gccEmployeeBp: number | null
    gccEmployerBp: number | null
  }
  emirati: EmiratiRules
  serviceChargeFils: Fils
  tipsFils: Fils
  commissionFils: Fils
  adjustments: readonly { kind: ItemKind; amountFils: Fils; note: string }[]
  advances: readonly { id: string; leftFils: Fils; instalmentFils: Fils }[]
  correctionFils: Fils
  /** Annual leave left when leaving, in thousandths of a day. */
  leaveOwedMilli: number
  /** End-of-service held after last month. Null the first time. */
  previousProvisionFils: Fils | null
}

export interface LineResult {
  earnings: PayItem[]
  deductions: PayItem[]
  grossFils: Fils
  deductionsFils: Fils
  netFils: Fils
  /** End-of-service held after this month, and the change to report. */
  provisionFils: Fils
  gratuityChangeFils: Fils
  employerPensionFils: Fils
  /** Extra time, premiums and unpaid days, to compare when the month is looked at again. */
  variableFils: Fils
  advanceTaken: { id: string; amountFils: Fils }[]
  warnings: Omit<PayWarning, 'staffId'>[]
}

const share = (amount: Fils, part: number, whole: number): Fils =>
  Number(roundDiv(BigInt(amount) * BigInt(part), BigInt(whole)))

/** The days of a month the person was on the payroll. */
export function employedDays(month: string, staff: { startDate: string; endDate: string | null }): string[] {
  const from = staff.startDate > monthStart(month) ? staff.startDate : monthStart(month)
  const to = staff.endDate && staff.endDate < monthEnd(month) ? staff.endDate : monthEnd(month)
  return from > to ? [] : datesBetween(from, to)
}

/** Overtime, rest-day and holiday pay and unpaid time of a month: the part attendance and leave decide. */
export function variableItems(input: LineInput): PayItem[] {
  const { month, staff, rules } = input
  const days = employedDays(month, staff)
  const last = days.at(-1)
  const rate = last ? (rateOn(input.rates, last) ?? rateOn(input.rates, monthEnd(month))) : undefined
  if (!rate || !last) return []
  const items: PayItem[] = []
  const dayDivisor = rules.dayDivisor
  const wage = wageOf(rate)

  const shares = paidShares(staff.startDate, input.leave, rules)
  const unpaid = days.filter((d) => shares.get(d)?.share === 'unpaid').length
  const half = days.filter((d) => shares.get(d)?.share === 'half').length
  const wholeMonthUnpaid = unpaid === days.length
  const fixed = salaryParts(input).reduce((sum, i) => sum + i.amountFils, 0)
  if (unpaid > 0) {
    const amount = wholeMonthUnpaid ? fixed : Math.min(fixed, share(wage, unpaid, dayDivisor))
    items.push({ kind: 'unpaid_days', amountFils: -amount, days: unpaid })
  }
  if (half > 0) items.push({ kind: 'sick_half', amountFils: -share(wage, half, dayDivisor * 2), days: half })

  const extra = extraTime(month, staff, input.worked, input)
  const hour = dayDivisor * staff.dailyHours * 60 * 10_000
  const overtime = (kind: ItemKind, minutes: number, rateBp: number) => {
    if (minutes > 0) items.push({ kind, minutes, amountFils: share(rate.basicFils, minutes * rateBp, hour) })
  }
  overtime('overtime', extra.overtimeMinutes, rules.overtimeRateBp)
  overtime('night_overtime', extra.nightOvertimeMinutes, rules.nightOvertimeRateBp)
  const premium = (kind: ItemKind, count: number, extraBp: number) => {
    if (count === 0) return
    const amount = share(wage * 10_000 + rate.basicFils * extraBp, count, dayDivisor * 10_000)
    items.push({ kind, days: count, amountFils: amount })
  }
  premium('rest_day', extra.restDays, rules.restDayExtraBp)
  premium('holiday', extra.holidays, rules.holidayExtraBp)
  return items
}

/** Basic wage and allowances for the days employed, also when pay changed during the month. */
function salaryParts(input: Pick<LineInput, 'month' | 'staff' | 'rates'>): PayItem[] {
  const days = employedDays(input.month, input.staff)
  const inMonth = Number(monthEnd(input.month).slice(8))
  const sums = { basic: 0n, housing: 0n, transport: 0n, other_allowance: 0n }
  for (const day of days) {
    const rate = rateOn(input.rates, day)
    if (!rate) continue
    sums.basic += BigInt(rate.basicFils)
    sums.housing += BigInt(rate.housingFils)
    sums.transport += BigInt(rate.transportFils)
    sums.other_allowance += BigInt(rate.otherFils)
  }
  return (Object.keys(sums) as (keyof typeof sums)[])
    .map((kind) => ({
      kind,
      amountFils: Number(roundDiv(sums[kind], BigInt(inMonth))),
      ...(days.length < inMonth ? { days: days.length } : {}),
    }))
    .filter((i) => i.amountFils !== 0)
}

/** One person's month. */
export function payLine(input: LineInput): LineResult {
  const { month, staff, rules, limits } = input
  const days = employedDays(month, staff)
  const last = days.at(-1) ?? monthEnd(month)
  const rate = rateOn(input.rates, last)
  const warnings: LineResult['warnings'] = []
  if (!rate) warnings.push({ code: 'no_pay' })

  const salary = salaryParts(input)
  const variable = variableItems(input)
  const earnings: PayItem[] = [...salary, ...variable]
  const earn = (kind: ItemKind, amountFils: Fils, more: Partial<PayItem> = {}) => {
    if (amountFils !== 0) earnings.push({ kind, amountFils, ...more })
  }
  earn('service_charge', input.serviceChargeFils)
  earn('tips', input.tipsFils)
  earn('commission', input.commissionFils)
  for (const a of input.adjustments) {
    if (['bonus', 'commission', 'other_earning'].includes(a.kind))
      earn(a.kind, a.amountFils, { note: a.note })
  }
  earn('correction', input.correctionFils)

  const leaving = !!staff.endDate && staff.endDate.startsWith(month)
  const service = rate
    ? gratuity({
        start: staff.startDate,
        lastDay: last,
        basicFils: rate.basicFils,
        wageFils: wageOf(rate),
        unpaidDays: unpaidDaysUntil(input, last),
        partTime: staff.contractType === 'part_time',
        weeklyHours: staff.weeklyHours,
        rules,
      })
    : { provisionFils: 0, payableFils: 0, days: 0 }
  if (leaving && rate) {
    if (input.leaveOwedMilli > 0) {
      earn('leave_payout', share(rate.basicFils, input.leaveOwedMilli, rules.dayDivisor * 1000), {
        days: Math.round(input.leaveOwedMilli / 1000),
      })
    }
    earn('gratuity', service.payableFils)
  }

  const deductions: PayItem[] = []
  const wage = rate ? wageOf(rate) : 0
  const gross = earnings.reduce((sum, i) => sum + i.amountFils, 0)

  // Fines and damage have their own cap in days of wage; everything together may not pass half of the pay.
  let limited = false
  const take = (kind: ItemKind, wanted: Fils, room: Fils, note?: string): Fils => {
    const amount = Math.max(0, Math.min(wanted, room))
    if (amount < wanted) limited = true
    if (amount > 0) deductions.push({ kind, amountFils: amount, ...(note ? { note } : {}) })
    return amount
  }
  let employerPensionFils = 0
  let total = 0
  const rates =
    staff.nationality === 'uae'
      ? [input.pension.uaeEmployeeBp, input.pension.uaeEmployerBp]
      : staff.nationality === 'gcc'
        ? [input.pension.gccEmployeeBp, input.pension.gccEmployerBp]
        : null
  if (rates) {
    const [employeeBp, employerBp] = rates
    if (employeeBp === null || employerBp === null) warnings.push({ code: 'pension_not_set' })
    const base = Math.max(
      0,
      [...salary, ...variable.filter((i) => i.amountFils < 0)].reduce((sum, i) => sum + i.amountFils, 0),
    )
    employerPensionFils = share(base, employerBp ?? 0, 10_000)
    total += take('pension', share(base, employeeBp ?? 0, 10_000), gross)
  }
  const dayCap = share(wage, limits.penaltyDays, rules.dayDivisor)
  const half = Math.max(0, share(gross, limits.totalBp, 10_000))
  const room = { penalty: dayCap, damage: dayCap }
  for (const a of input.adjustments) {
    if (a.kind === 'penalty' || a.kind === 'damage') {
      const taken = take(a.kind, a.amountFils, Math.min(room[a.kind], half - total), a.note)
      room[a.kind] -= taken
      total += taken
    } else if (a.kind === 'meals' || a.kind === 'uniform' || a.kind === 'other_deduction') {
      total += take(a.kind, a.amountFils, half - total, a.note)
    }
  }
  const advanceTaken: LineResult['advanceTaken'] = []
  let advanceRoom = share(wage, limits.advanceRepaymentBp, 10_000)
  for (const advance of input.advances) {
    // A leaver repays what is left, as far as the overall limit allows.
    const wanted = leaving ? advance.leftFils : Math.min(advance.instalmentFils, advance.leftFils)
    const amount = take('advance', wanted, Math.min(leaving ? wanted : advanceRoom, half - total))
    total += amount
    advanceRoom -= amount
    if (amount > 0) advanceTaken.push({ id: advance.id, amountFils: amount })
  }
  if (limited) warnings.push({ code: 'deduction_limited' })

  const net = gross - total
  if (net < 0) warnings.push({ code: 'negative_net' })
  if (staff.nationality === 'uae' && rate && wage < input.emirati.minimumWageFils) {
    warnings.push({ code: 'emirati_minimum' })
  }

  const provisionFils = leaving ? 0 : service.provisionFils
  let before = input.previousProvisionFils
  if (before === null) {
    const dayBefore = addDays(monthStart(month), -1)
    const earlier = rateOn(input.rates, dayBefore) ?? rate
    before =
      earlier && staff.startDate <= dayBefore
        ? gratuity({
            start: staff.startDate,
            lastDay: dayBefore,
            basicFils: earlier.basicFils,
            wageFils: wageOf(earlier),
            unpaidDays: unpaidDaysUntil(input, dayBefore),
            partTime: staff.contractType === 'part_time',
            weeklyHours: staff.weeklyHours,
            rules,
          }).provisionFils
        : 0
  }

  return {
    earnings,
    deductions,
    grossFils: gross,
    deductionsFils: total,
    netFils: Math.max(0, net),
    provisionFils,
    // What was paid out with the leaver is already in gross, so only the rest of the change is left.
    gratuityChangeFils: provisionFils - before,
    employerPensionFils,
    variableFils: variable.reduce((sum, i) => sum + i.amountFils, 0),
    advanceTaken,
    warnings,
  }
}

/** Unpaid leave does not count as service. */
export function unpaidDaysUntil(input: Pick<LineInput, 'staff' | 'leave' | 'rules'>, until: string): number {
  let count = 0
  for (const [day, { share: paid }] of paidShares(input.staff.startDate, input.leave, input.rules)) {
    if (paid === 'unpaid' && day <= until) count += 1
  }
  return count
}
