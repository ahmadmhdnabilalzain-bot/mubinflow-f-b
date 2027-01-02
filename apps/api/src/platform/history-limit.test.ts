import { describe, expect, it } from 'vitest'
import { limitHistory } from './history-limit.ts'

const TODAY = '2027-03-31'
const limit = (query: Record<string, unknown>, fields = ['from', 'to']) =>
  limitHistory(new Set(fields), query, 30, TODAY)

describe('looking back only so far', () => {
  it('lets recent dates through and refuses older ones', () => {
    expect(limit({ from: '2027-03-01', to: TODAY })).toEqual({ from: '2027-03-01', to: TODAY })
    expect(() => limit({ from: '2027-02-28' })).toThrow(/30 days/)
    expect(() => limit({ date: '2027-01-01' }, ['date'])).toThrow()
    expect(() => limit({ month: '2027-02' }, ['month'])).toThrow()
    expect(() => limit({ year: '2026' }, ['year'])).toThrow()
    expect(limit({ month: '2027-03' }, ['month'])).toEqual({ month: '2027-03' })
  })

  it('starts an open list at the limit', () => {
    expect(limit({ to: TODAY })).toEqual({ from: '2027-03-01', to: TODAY })
    expect(limit({}, ['q'])).toEqual({})
  })
})
