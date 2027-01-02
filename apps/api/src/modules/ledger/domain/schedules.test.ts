import { describe, expect, it } from 'vitest'
import { depreciationPlan, loanSchedule } from './schedules.ts'

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)

describe('depreciation', () => {
  it('writes off the cost less what it will be worth, to the fil', () => {
    const plan = depreciationPlan({ boughtOn: '2027-11-15', costFils: 100_000, residualFils: 1, months: 7 })
    expect(plan[0]?.month).toBe('2027-11')
    expect(plan.at(-1)?.month).toBe('2028-05')
    expect(sum(plan.map((p) => p.fils))).toBe(99_999)
    expect(Math.max(...plan.map((p) => p.fils)) - Math.min(...plan.map((p) => p.fils))).toBeLessThanOrEqual(1)
  })
})

describe('loan schedules', () => {
  const loan = { principalFils: 10_000_000, rateBp: 600, months: 12, firstDue: '2027-01-31' } as const

  it('repays equal amounts each month, and the principal exactly', () => {
    const plan = loanSchedule({ ...loan, method: 'equal_payments' })
    // AED 100,000 at 6 percent over a year: the usual bank figure is AED 8,606.64 a month.
    expect(plan[0]).toMatchObject({ interestFils: 50_000, principalFils: 810_664 })
    expect(sum(plan.map((p) => p.principalFils))).toBe(10_000_000)
    for (const p of plan.slice(0, -1)) expect(p.principalFils + p.interestFils).toBe(860_664)
    expect(
      Math.abs((plan.at(-1)?.principalFils ?? 0) + (plan.at(-1)?.interestFils ?? 0) - 860_664),
    ).toBeLessThan(12)
  })

  it('keeps to the end of shorter months', () => {
    const plan = loanSchedule({ ...loan, method: 'equal_payments' })
    expect(plan.slice(0, 4).map((p) => p.dueDate)).toEqual([
      '2027-01-31',
      '2027-02-28',
      '2027-03-31',
      '2027-04-30',
    ])
  })

  it('repays the same principal each month when asked, and works without interest', () => {
    const plan = loanSchedule({ ...loan, months: 3, rateBp: 0, method: 'equal_principal' })
    expect(plan.map((p) => p.principalFils)).toEqual([3_333_334, 3_333_333, 3_333_333])
    expect(plan.every((p) => p.interestFils === 0)).toBe(true)
  })
})
