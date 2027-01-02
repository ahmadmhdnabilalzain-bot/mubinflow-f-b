import type { FineStatus } from '@mubinflow/contracts'
import { addDays, daysBetween } from '@mubinflow/core'

/** What a fine's record and its steps add up to on a given day. No database, no clock. */
export interface FineFacts {
  amountFils: number
  payBy: string | null
  objectBy: string | null
}
export interface StepFacts {
  kind: 'objected' | 'decided' | 'paid' | 'prevented' | 'withdrawn'
  outcome: 'upheld' | 'reduced' | 'cancelled' | null
  amountFils: number | null
  payBy: string | null
}

export function fineState(fine: FineFacts, steps: readonly StepFacts[], today: string) {
  const of = (kind: StepFacts['kind']) => steps.find((s) => s.kind === kind)
  const objected = of('objected')
  const decided = of('decided')
  const paid = of('paid')
  const amountFils =
    decided?.outcome === 'reduced' && decided.amountFils ? decided.amountFils : fine.amountFils
  const payBy = decided?.payBy ?? fine.payBy
  const status: FineStatus = of('withdrawn')
    ? 'withdrawn'
    : paid
      ? 'paid'
      : decided?.outcome === 'cancelled'
        ? 'cancelled'
        : objected && !decided
          ? 'objected'
          : 'to_pay'
  const waiting = status === 'to_pay' || status === 'objected'
  const canObject = status === 'to_pay' && !objected && !!fine.objectBy && fine.objectBy >= today
  // While an objection is answered nothing is due, so nothing is late either.
  const dates = status === 'to_pay' ? [canObject ? fine.objectBy : null, payBy] : []
  const nextDate = dates.filter((d): d is string => !!d).sort()[0] ?? null
  return {
    status,
    amountFils,
    payBy,
    overdue: status === 'to_pay' && !!payBy && payBy < today,
    daysLeft: nextDate === null ? null : daysBetween(today, nextDate),
    next: !waiting
      ? null
      : status === 'objected'
        ? ('await_decision' as const)
        : canObject
          ? ('object_or_pay' as const)
          : ('pay' as const),
    canObject,
    prevented: !!of('prevented'),
  }
}

/** Fines of the same kind at the same place in the twelve months before this one. */
export function earlierSameKind(
  fine: { id: string; branchId: string; category: string; issuedOn: string },
  others: readonly { id: string; branchId: string; category: string; issuedOn: string }[],
): number {
  const from = addDays(fine.issuedOn, -365)
  return others.filter(
    (o) =>
      o.id !== fine.id &&
      o.branchId === fine.branchId &&
      o.category === fine.category &&
      o.issuedOn >= from &&
      // Same day: the one with the smaller id came first, so two are not each counted as the other's earlier one.
      (o.issuedOn < fine.issuedOn || (o.issuedOn === fine.issuedOn && o.id < fine.id)),
  ).length
}

/** The days before a deadline on which somebody is told. */
const REMIND_AT = [7, 3, 1, 0]

export function fineReminder(daysLeft: number): { step: string; severity: 'warning' | 'critical' } | null {
  if (daysLeft < 0) return { step: 'late', severity: 'critical' }
  const step = [...REMIND_AT].reverse().find((d) => daysLeft <= d)
  return step === undefined ? null : { step: `d${step}`, severity: step <= 1 ? 'critical' : 'warning' }
}
