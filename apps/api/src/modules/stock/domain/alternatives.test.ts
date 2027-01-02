import { describe, expect, it } from 'vitest'
import { byUsefulness, type Candidate, canStandIn } from './alternatives.ts'

const thing = (id: string, extra: Partial<Candidate> = {}): Candidate => ({
  id,
  name: id,
  category: 'dairy',
  baseUnit: 'ml',
  agreed: false,
  onHandQty: 0,
  adds: 0,
  ...extra,
})

describe('what can stand in', () => {
  it('needs the same measure, and the same kind unless the kitchen agreed it', () => {
    const milk = thing('milk')
    expect(canStandIn(milk, thing('oat'))).toBe(true)
    expect(canStandIn(milk, milk)).toBe(false)
    expect(canStandIn(milk, thing('cheese', { baseUnit: 'g', agreed: true }))).toBe(false)
    expect(canStandIn(milk, thing('coconut', { category: 'dry' }))).toBe(false)
    expect(canStandIn(milk, thing('coconut', { category: 'dry', agreed: true }))).toBe(true)
  })

  it('puts agreed first, then what is there, then the fewest new allergens', () => {
    const order = [
      thing('b', { onHandQty: 5, adds: 2 }),
      thing('c'),
      thing('d', { agreed: true }),
      thing('a', { onHandQty: 5, adds: 1 }),
    ].sort(byUsefulness)
    expect(order.map((c) => c.id)).toEqual(['d', 'a', 'b', 'c'])
  })
})
