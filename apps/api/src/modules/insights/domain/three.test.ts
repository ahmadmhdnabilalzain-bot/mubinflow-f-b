import { describe, expect, it } from 'vitest'
import { LEAST_FILS, topThings } from './three.ts'

const thing = (key: string, worthFils: number) => ({ key, worthFils })

describe('three things today', () => {
  it('keeps the three with the most dirhams, and says how many more there are', () => {
    const found = topThings(
      [thing('a', 1_000), thing('b', 90_000), thing('c', 5_000), thing('d', 20_000), thing('e', 800)],
      new Set(),
    )
    expect(found.things.map((t) => t.key)).toEqual(['b', 'd', 'c'])
    expect(found.more).toBe(2)
  })

  it('leaves out what is put off for today, and what is not worth a minute', () => {
    const found = topThings(
      [thing('a', 9_000), thing('b', LEAST_FILS - 1), thing('c', LEAST_FILS)],
      new Set(['a']),
    )
    expect(found).toEqual({ things: [thing('c', LEAST_FILS)], more: 0 })
  })

  it('orders equal worth the same way every time', () => {
    const one = topThings([thing('b', 1_000), thing('a', 1_000)], new Set())
    const two = topThings([thing('a', 1_000), thing('b', 1_000)], new Set())
    expect(one).toEqual(two)
  })
})
