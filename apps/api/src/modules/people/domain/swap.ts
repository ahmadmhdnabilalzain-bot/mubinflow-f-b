/** What a swap of one shift would change, before anybody agrees to it. */
import type { RotaWarning } from '@mubinflow/contracts'
import { addDays, type Fils, roundDiv } from '@mubinflow/core'
import { type RotaContext, type RotaPerson, type RotaShift, rotaWarnings, shiftCost } from './rota.ts'
import { shiftMinutes, span } from './time.ts'

export interface SwapPay {
  monthlyWageFils: Fils
  weeklyHours: number
}

export interface SwapEffect {
  /** Only what is new or worse because of the swap, for either of the two. */
  warnings: RotaWarning[]
  needsAccept: boolean
  /** More time over the day's or week's limit than before, for whoever takes the shift. */
  overtimeMinutes: number
  /** The shortest time between this shift and the taker's shifts of the same and neighbouring days. */
  restMinutes: number | null
  /** What the week's wages change by, overtime premium included. Null without both people's pay. */
  costChangeFils: Fils | null
}

const OVER = new Set<RotaWarning['code']>(['over_day', 'over_week', 'ramadan_hours'])

/** Longer hours are lawful when paid as overtime. Anything else is something the law or the venue forbids. */
export const forbidden = (warnings: readonly RotaWarning[]) => warnings.filter((w) => !OVER.has(w.code))

function restAround(shift: RotaShift, others: readonly RotaShift[]): number | null {
  const [from, to] = span(shift.from, shift.to)
  const gaps = [-1, 0, 1].flatMap((offset) => {
    const day = addDays(shift.day, offset)
    return others
      .filter((s) => s.day === day)
      .map((s) => {
        const [a, b] = span(s.from, s.to)
        return Math.max(0, a + offset * 1440 - to, from - (b + offset * 1440))
      })
  })
  return gaps.length > 0 ? Math.min(...gaps) : null
}

export function swapEffect(input: {
  week: string
  shift: RotaShift
  from: RotaPerson
  to: RotaPerson
  shifts: readonly RotaShift[]
  context: RotaContext
  pay?: { from: SwapPay | null; to: SwapPay | null }
}): SwapEffect {
  const { week, shift, from, to, shifts, context } = input
  const moved = shifts.map((s) => (s.id === shift.id ? { ...s, staffId: to.id } : s))
  const key = (w: RotaWarning) => `${w.staffId}:${w.day}:${w.code}`
  const people = [from, to]
  const before = new Map(rotaWarnings(week, people, shifts, context).map((w) => [key(w), w]))
  const warnings = rotaWarnings(week, people, moved, context).filter((w) => {
    const old = before.get(key(w))
    return !old || (w.minutes ?? 0) > (old.minutes ?? 0)
  })
  // The day and the week can report the same minutes, so the larger counts and they are not added.
  const added = warnings
    .filter((w) => w.staffId === to.id && OVER.has(w.code))
    .map((w) => (w.minutes ?? 0) - (before.get(key(w))?.minutes ?? 0))
  const overtimeMinutes = Math.max(0, ...added)

  let costChangeFils: Fils | null = null
  const { pay } = input
  if (pay?.from && pay.to) {
    const minutes = shiftMinutes(shift.from, shift.to, shift.breakMinutes)
    const cost = (p: SwapPay, m: number) => shiftCost(p.monthlyWageFils, p.weeklyHours, m)
    const premium = Number(
      roundDiv(
        BigInt(cost(pay.to, overtimeMinutes)) * BigInt(context.rules.overtimeRateBp - 10_000),
        10_000n,
      ),
    )
    costChangeFils = cost(pay.to, minutes) + premium - cost(pay.from, minutes)
  }
  return {
    warnings,
    needsAccept: forbidden(warnings).length > 0,
    overtimeMinutes,
    restMinutes: restAround(
      shift,
      shifts.filter((s) => s.staffId === to.id && s.id !== shift.id),
    ),
    costChangeFils,
  }
}
