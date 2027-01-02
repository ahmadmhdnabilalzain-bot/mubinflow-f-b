import { describe, expect, it } from 'vitest'
import { hoursOfDay } from './hours.ts'

const empty = (hour: number) => ({ hour, fils: 0 })

describe('the hours of a business day', () => {
  it('keeps the quiet hours in their place', () => {
    const rows = [
      { hour: 16, fils: 5 },
      { hour: 19, fils: 9 },
    ]
    expect(hoursOfDay(rows, 5, empty).map((h) => [h.hour, h.fils])).toEqual([
      [16, 5],
      [17, 0],
      [18, 0],
      [19, 9],
    ])
  })

  it('puts the small hours after the evening they belong to', () => {
    const rows = [
      { hour: 1, fils: 3 },
      { hour: 22, fils: 7 },
    ]
    expect(hoursOfDay(rows, 5, empty).map((h) => h.hour)).toEqual([22, 23, 0, 1])
  })

  it('has nothing to show for a day without sales', () => {
    expect(hoursOfDay([], 5, empty)).toEqual([])
  })
})
