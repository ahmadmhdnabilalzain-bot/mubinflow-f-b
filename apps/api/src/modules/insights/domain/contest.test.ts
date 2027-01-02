import { describe, expect, it } from 'vitest'
import { contestState, standings } from './contest.ts'

describe('a contest', () => {
  it('shares a place between equal figures and leaves out who sold nothing', () => {
    const places = standings([
      { name: 'C', score: 5 },
      { name: 'A', score: 9 },
      { name: 'D', score: 0 },
      { name: 'B', score: 5 },
      { name: 'E', score: 1 },
    ])
    expect(places.map((p) => [p.name, p.place])).toEqual([
      ['A', 1],
      ['B', 2],
      ['C', 2],
      ['E', 4],
    ])
  })

  it('is coming, running or over by the venue’s day', () => {
    expect(contestState('2027-01-01', '2027-01-02', '2027-01-09')).toBe('coming')
    expect(contestState('2027-01-09', '2027-01-02', '2027-01-09')).toBe('running')
    expect(contestState('2027-01-10', '2027-01-02', '2027-01-09')).toBe('over')
  })
})
