import { wageDueRules } from '@mubinflow/uae-rules'
import { describe, expect, it } from 'vitest'
import { wageStanding } from './wages.ts'

const rules = wageDueRules('2027-02-01')
const due = '2027-02-01'
const line = (staffId: string, netFils: number, paid: number, paidOn = due) => ({
  staffId,
  netFils,
  transfers: paid ? [{ amountFils: paid, paidOn }] : [],
})
const stand = (today: string, lines: ReturnType<typeof line>[]) => wageStanding(due, today, lines, rules)

describe('wages against the 85%', () => {
  it('is kept at 85% of all wages, and still names who is short', () => {
    const result = stand('2027-02-10', [line('a', 850_000, 850_000), line('b', 150_000, 0)])
    expect(result).toMatchObject({ shareBp: 8_500, compliant: true, stage: null })
    expect(result.short).toEqual([{ staffId: 'b', shortFils: 150_000 }])
  })

  it('is broken one fils under', () => {
    expect(stand('2027-02-10', [line('a', 100_000, 84_999)])).toMatchObject({ compliant: false })
  })

  it('moves up the stages by day and marks the ones the sources disagree on', () => {
    const at = (today: string) => stand(today, [line('a', 100_000, 0)]).stage
    expect(at('2027-02-02')).toBeNull()
    expect(at('2027-02-03')).toMatchObject({ day: 2, code: 'alerts', uncertain: false })
    expect(at('2027-02-12')).toMatchObject({ day: 11, code: 'fine' })
    expect(at('2027-02-17')).toMatchObject({ day: 16, uncertain: true })
    expect(at('2027-03-01')).toMatchObject({ day: 21, uncertain: true })
  })

  it('keeps apart what was on time', () => {
    expect(stand('2027-02-09', [line('a', 100_000, 100_000, '2027-02-08')])).toMatchObject({
      compliant: true,
      onTimeShareBp: 0,
    })
  })
})
