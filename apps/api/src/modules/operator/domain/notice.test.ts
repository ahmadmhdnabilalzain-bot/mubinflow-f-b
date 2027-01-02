import { describe, expect, it } from 'vitest'
import { quietWork } from './notice.ts'

const at = (iso: string) => new Date(iso)
const quiet = (from: string, to: string) => quietWork(at(from), at(to), 240)

describe('planned work', () => {
  it('stays in the morning hours of the UAE', () => {
    // 04:00 to 06:00 in Dubai.
    expect(quiet('2027-03-01T00:00:00Z', '2027-03-01T02:00:00Z')).toBe(true)
    // 03:00: clubs are still open.
    expect(quiet('2027-02-28T23:00:00Z', '2027-03-01T01:00:00Z')).toBe(false)
    // Until 11:00: lunch is being prepared.
    expect(quiet('2027-03-01T04:00:00Z', '2027-03-01T07:00:00Z')).toBe(false)
    // A whole day that starts and ends in the morning.
    expect(quiet('2027-03-01T00:00:00Z', '2027-03-02T01:00:00Z')).toBe(false)
  })
})
