import type { LeaveKind } from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import type { LabourRules } from '@mubinflow/uae-rules'
import { addMonths, datesBetween, monthsServed } from './time.ts'

export interface LeaveSpan {
  kind: LeaveKind
  from: string
  to: string
  /** How a kind the company added itself is paid. */
  paid?: PaidShare | null
}

/** Annual leave earned by the end of a day, in thousandths of a day. */
export function annualEarnedMilli(start: string, on: string, rules: LabourRules): number {
  const months = monthsServed(start, on)
  if (months < 6) return 0
  if (months < 12) return months * rules.annualLeaveDaysPerMonthFirstYear * 1000
  return (
    Math.floor(months / 12) * rules.annualLeaveDays * 1000 +
    Math.floor(((months % 12) * rules.annualLeaveDays * 1000) / 12)
  )
}

export const leaveDays = (l: { from: string; to: string }): string[] => datesBetween(l.from, l.to)

export type PaidShare = 'full' | 'half' | 'unpaid'

/**
 * How each day of approved leave is paid. Sick days are counted per year of service after probation
 * (15 full, 30 half, then unpaid); maternity per request (45 full, 15 half, then unpaid).
 */
export function paidShares(
  start: string,
  leave: readonly LeaveSpan[],
  rules: LabourRules,
): Map<string, { kind: LeaveKind; share: PaidShare }> {
  const out = new Map<string, { kind: LeaveKind; share: PaidShare }>()
  const probationEnd = addMonths(start, rules.probationMonths)
  const sickByYear = new Map<number, number>()
  for (const span of [...leave].sort((a, b) => a.from.localeCompare(b.from))) {
    for (const [index, day] of leaveDays(span).entries()) {
      if (out.has(day)) continue
      let share: PaidShare = 'full'
      if (span.kind === 'unpaid') share = 'unpaid'
      else if (span.kind === 'other') share = span.paid ?? 'full'
      else if (span.kind === 'sick') {
        if (day < probationEnd) share = 'unpaid'
        else {
          const year = Math.floor(monthsServed(start, addDays(day, -1)) / 12)
          const used = (sickByYear.get(year) ?? 0) + 1
          sickByYear.set(year, used)
          share =
            used <= rules.sickFullDays
              ? 'full'
              : used <= rules.sickFullDays + rules.sickHalfDays
                ? 'half'
                : 'unpaid'
        }
      } else if (span.kind === 'maternity') {
        share =
          index < rules.maternityFullDays
            ? 'full'
            : index < rules.maternityFullDays + rules.maternityHalfDays
              ? 'half'
              : 'unpaid'
      }
      out.set(day, { kind: span.kind, share })
    }
  }
  return out
}

/** Sick days used in the current year of service, split by how they were paid. */
export function sickUsed(start: string, leave: readonly LeaveSpan[], on: string, rules: LabourRules) {
  const year = Math.floor(monthsServed(start, addDays(on, -1)) / 12)
  const used = { full: 0, half: 0, unpaid: 0 }
  for (const [day, { kind, share }] of paidShares(start, leave, rules)) {
    if (kind === 'sick' && Math.floor(monthsServed(start, addDays(day, -1)) / 12) === year) used[share] += 1
  }
  return used
}

export function annualBalanceMilli(input: {
  start: string
  on: string
  leave: readonly LeaveSpan[]
  adjustmentsMilli: number
  rules: LabourRules
}): number {
  const taken = input.leave
    .filter((l) => l.kind === 'annual')
    .reduce((sum, l) => sum + leaveDays(l).length, 0)
  return annualEarnedMilli(input.start, input.on, input.rules) + input.adjustmentsMilli - taken * 1000
}
