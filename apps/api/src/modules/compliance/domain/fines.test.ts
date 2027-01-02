import { describe, expect, it } from 'vitest'
import { earlierSameKind, fineReminder, fineState, type StepFacts } from './fines.ts'

const fine = { amountFils: 100_000, payBy: '2027-01-31', objectBy: '2027-01-15' }
const step = (kind: StepFacts['kind'], more: Partial<StepFacts> = {}): StepFacts => ({
  kind,
  outcome: null,
  amountFils: null,
  payBy: null,
  ...more,
})

describe('the state of a fine', () => {
  it('waits for the last day to object first, then for the last day to pay', () => {
    expect(fineState(fine, [], '2027-01-10')).toMatchObject({
      status: 'to_pay',
      next: 'object_or_pay',
      daysLeft: 5,
      overdue: false,
    })
    // The last day to object still counts.
    expect(fineState(fine, [], '2027-01-15')).toMatchObject({ canObject: true, daysLeft: 0 })
    expect(fineState(fine, [], '2027-01-16')).toMatchObject({ next: 'pay', daysLeft: 15 })
    expect(fineState(fine, [], '2027-02-02')).toMatchObject({ overdue: true, daysLeft: -2 })
  })

  it('is not late while an objection waits for its answer', () => {
    expect(fineState(fine, [step('objected')], '2027-02-10')).toMatchObject({
      status: 'objected',
      next: 'await_decision',
      overdue: false,
      daysLeft: null,
    })
  })

  it('takes the new amount and day from the answer', () => {
    const reduced = [
      step('objected'),
      step('decided', { outcome: 'reduced', amountFils: 40_000, payBy: '2027-03-01' }),
    ]
    expect(fineState(fine, reduced, '2027-02-01')).toMatchObject({
      status: 'to_pay',
      amountFils: 40_000,
      payBy: '2027-03-01',
      next: 'pay',
    })
    const cancelled = [step('objected'), step('decided', { outcome: 'cancelled' })]
    expect(fineState(fine, cancelled, '2027-02-01')).toMatchObject({
      status: 'cancelled',
      next: null,
      overdue: false,
    })
  })

  it('stays paid, and a withdrawn entry counts for nothing', () => {
    expect(fineState(fine, [step('paid', { amountFils: 100_000 })], '2027-03-01')).toMatchObject({
      status: 'paid',
      overdue: false,
      daysLeft: null,
    })
    expect(fineState(fine, [step('withdrawn')], '2027-03-01')).toMatchObject({ status: 'withdrawn' })
  })
})

describe('the same kind again', () => {
  const row = (id: string, issuedOn: string, category = 'food_safety', branchId = 'a') => ({
    id,
    issuedOn,
    category,
    branchId,
  })
  it('counts only earlier ones of that kind at that branch within a year', () => {
    const now = row('5', '2027-06-01')
    const all = [
      now,
      row('1', '2027-01-01'),
      row('2', '2026-05-31'),
      row('3', '2027-01-01', 'labour'),
      row('4', '2027-01-01', 'food_safety', 'b'),
      row('6', '2027-06-02'),
    ]
    expect(earlierSameKind(now, all)).toBe(1)
    // Two on one day: only one of them is the other's earlier one.
    const a = row('a', '2027-06-01')
    const b = row('b', '2027-06-01')
    expect(earlierSameKind(a, [a, b]) + earlierSameKind(b, [a, b])).toBe(1)
  })
})

describe('when to say so', () => {
  it('speaks at seven, three, one and no days, and when late', () => {
    expect(fineReminder(8)).toBeNull()
    expect(fineReminder(7)).toEqual({ step: 'd7', severity: 'warning' })
    expect(fineReminder(4)).toEqual({ step: 'd7', severity: 'warning' })
    expect(fineReminder(1)).toEqual({ step: 'd1', severity: 'critical' })
    expect(fineReminder(0)).toEqual({ step: 'd0', severity: 'critical' })
    expect(fineReminder(-3)).toEqual({ step: 'late', severity: 'critical' })
  })
})
