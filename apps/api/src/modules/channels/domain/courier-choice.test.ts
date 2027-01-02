import { describe, expect, it } from 'vitest'
import { ranked, serves } from './courier-choice.ts'

const offers = [
  { courierId: 'a', feeFils: 1_500, etaMinutes: 40, priority: 2 },
  { courierId: 'b', feeFils: 2_000, etaMinutes: 20, priority: 3 },
  { courierId: 'c', feeFils: 1_800, etaMinutes: 30, priority: 1 },
]
const ids = (rule: 'cheapest' | 'fastest' | 'preferred') => ranked(offers, rule).map((o) => o.courierId)

describe('choosing a courier', () => {
  it('orders them by the venue’s rule', () => {
    expect(ids('cheapest')).toEqual(['a', 'c', 'b'])
    expect(ids('fastest')).toEqual(['b', 'c', 'a'])
    expect(ids('preferred')).toEqual(['c', 'a', 'b'])
  })

  it('leaves out a courier that does not go there', () => {
    expect(serves([], 'anywhere')).toBe(true)
    expect(serves(['Jumeirah', 'Al Wasl'], 'Villa 12, al-wasl road')).toBe(true)
    expect(serves(['الجميرا'], 'فيلا 3، الجميرا 1')).toBe(true)
    expect(serves(['Marina'], 'Villa 12, Al Wasl')).toBe(false)
  })
})
