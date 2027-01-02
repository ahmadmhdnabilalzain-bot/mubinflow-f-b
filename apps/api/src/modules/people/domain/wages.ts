import { daysBetween, type Fils } from '@mubinflow/core'
import { WAGE_STAGES, type WageDueRules } from '@mubinflow/uae-rules'

export interface WageLine {
  staffId: string
  netFils: Fils
  transfers: readonly { amountFils: Fils; paidOn: string }[]
}

const shareBp = (part: Fils, whole: Fils): number =>
  whole === 0 ? 10_000 : Number((BigInt(part) * 10_000n) / BigInt(whole))

/**
 * Where a month's wages stand. Net pay is what is due: the lawful deductions are already out of it, so any
 * person paid less than that is short. The company keeps the law once the share of all of it is moved.
 */
export function wageStanding(dueOn: string, today: string, lines: readonly WageLine[], rules: WageDueRules) {
  let totalFils = 0
  let transferredFils = 0
  let onTimeFils = 0
  const short: { staffId: string; shortFils: Fils }[] = []
  for (const line of lines) {
    const moved = line.transfers.reduce((sum, t) => sum + t.amountFils, 0)
    totalFils += line.netFils
    transferredFils += moved
    onTimeFils += line.transfers.filter((t) => t.paidOn <= dueOn).reduce((sum, t) => sum + t.amountFils, 0)
    if (moved < line.netFils) short.push({ staffId: line.staffId, shortFils: line.netFils - moved })
  }
  const share = shareBp(transferredFils, totalFils)
  const compliant = share >= rules.compliantBp
  const daysLate = Math.max(0, daysBetween(dueOn, today))
  const stage = compliant ? null : (WAGE_STAGES.findLast((s) => daysLate >= s.day) ?? null)
  return {
    totalFils,
    transferredFils,
    shareBp: share,
    onTimeShareBp: shareBp(onTimeFils, totalFils),
    requiredBp: rules.compliantBp,
    compliant,
    daysLate,
    stage: stage && { day: stage.day, code: stage.code, uncertain: stage.uncertain },
    short,
  }
}
