import { describe, expect, it } from 'vitest'
import { dueBy, lineState, startDelays, stationFor } from './kitchen.ts'

describe('kitchen rules', () => {
  it('sends a dish to the station of its area, else the first, else the one kitchen', () => {
    const stations = [
      { id: 'hot', areas: ['kitchen'] },
      { id: 'bar', areas: ['bar', 'coffee'] },
    ]
    expect(stationFor('coffee', stations)).toBe('bar')
    expect(stationFor('pizza', stations)).toBe('hot')
    expect(stationFor('pizza', [])).toBeNull()
  })

  it('counts a line as far as its slowest part', () => {
    expect(lineState(['ready', 'preparing'])).toBe('preparing')
    expect(lineState(['served', 'ready'])).toBe('ready')
    expect(lineState([])).toBeNull()
  })

  it('is late after the dish’s own time, or the usual one', () => {
    expect(dueBy('2027-01-01T20:00:00.000Z', 25, 15)).toBe('2027-01-01T20:25:00.000Z')
    expect(dueBy('2027-01-01T23:50:00.000Z', null, 15)).toBe('2027-01-02T00:05:00.000Z')
  })
})

describe('cooking dishes so that they end together', () => {
  it('starts the longest first and each other one late enough', () => {
    expect(startDelays([12, 4, 12, 9])).toEqual([0, 8, 0, 3])
  })

  it('leaves dishes without a time to the cook, and needs two to line up', () => {
    expect(startDelays([12, null, 5])).toEqual([0, null, 7])
    expect(startDelays([12, null])).toEqual([null, null])
    expect(startDelays([0, 0])).toEqual([null, null])
  })
})
