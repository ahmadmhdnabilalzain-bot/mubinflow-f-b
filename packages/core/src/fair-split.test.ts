import { describe, expect, it } from 'vitest'
import {
  type FairLine,
  type FairPerson,
  fairShares,
  removePerson,
  sharersOf,
  toggleSharer,
} from './fair-split.ts'

const person = (id: string, over: Partial<FairPerson> = {}): FairPerson => ({
  id,
  child: false,
  drinks: false,
  ...over,
})
const line = (id: string, amountFils: number, alcohol = false): FairLine => ({ id, amountFils, alcohol })

const table = [person('omar', { drinks: true }), person('sara'), person('lina', { child: true })]
const sum = (list: number[]) => list.reduce((s, x) => s + x, 0)

describe('a fair split', () => {
  it('puts drinks on the drinkers, shared dishes on the adults and nothing on a child', () => {
    const shares = fairShares({
      lines: [line('mezze', 6_000), line('wine', 4_000, true), line('juice', 1_500)],
      people: table,
      totalFils: 11_500,
    })
    expect(shares.map((s) => s.dueFils)).toEqual([7_750, 3_750, 0])
  })

  it('charges a dish to those named for it, and never to a child', () => {
    expect(sharersOf(line('steak', 9_000), table, ['sara', 'lina'])).toEqual(['sara'])
    // Only a child named: the adults take it.
    expect(sharersOf(line('nuggets', 3_000), table, ['lina'])).toEqual(['omar', 'sara'])
    expect(sharersOf(line('beer', 3_000, true), [person('sara')])).toEqual(['sara'])
  })

  it('adds up to the fil, with charges on top shared as the dishes are', () => {
    const shares = fairShares({
      lines: [line('a', 1_000), line('b', 333), line('c', 1, true)],
      people: [person('x', { drinks: true }), person('y'), person('z')],
      totalFils: 1_571,
    })
    expect(sum(shares.map((s) => s.shareFils))).toBe(1_571)
    expect(sum(shares.map((s) => s.dueFils))).toBe(1_571)
  })

  it('shares what is still open among those who have not paid their part', () => {
    const lines = [line('mezze', 6_000), line('wine', 4_000, true)]
    const shares = fairShares({ lines, people: table, totalFils: 10_000, paid: { sara: 3_000 } })
    expect(shares.map((s) => s.dueFils)).toEqual([7_000, 0, 0])
    // Coffee ordered after Sara paid: half of it is still hers.
    const more = fairShares({
      lines: [...lines, line('coffee', 2_000)],
      people: table,
      totalFils: 12_000,
      paid: { sara: 3_000 },
    })
    expect(more.map((s) => s.dueFils)).toEqual([8_000, 1_000, 0])
  })

  it('goes by the open amount when money was taken that is nobody’s here', () => {
    const shares = fairShares({
      lines: [line('mezze', 6_000)],
      people: table,
      totalFils: 6_000,
      openFils: 1_001,
    })
    expect(sum(shares.map((s) => s.dueFils))).toBe(1_001)
  })

  it('agrees to the fil for any table', () => {
    let seed = 7
    const next = (n: number) => {
      seed = (seed * 48_271) % 2_147_483_647
      return seed % n
    }
    for (let round = 0; round < 500; round++) {
      const people = Array.from({ length: 1 + next(6) }, (_, i) =>
        person(`p${i}`, { child: i > 0 && next(4) === 0, drinks: next(2) === 0 }),
      )
      const lines = Array.from({ length: next(8) }, (_, i) => line(`l${i}`, next(20_000), next(3) === 0))
      const totalFils = sum(lines.map((l) => l.amountFils)) + next(500)
      const paid = { p0: next(totalFils + 1) }
      const shares = fairShares({ lines, people, totalFils, paid })
      expect(sum(shares.map((s) => s.dueFils))).toBe(totalFils - paid.p0)
      expect(shares.every((s) => s.dueFils >= 0)).toBe(true)
      expect(sum(shares.map((s) => s.shareFils))).toBe(totalFils)
      for (const p of people.filter((p) => p.child)) {
        expect(shares.find((s) => s.id === p.id)?.shareFils).toBe(0)
      }
    }
  })

  it('needs somebody who pays', () => {
    expect(() => fairShares({ lines: [], people: [person('a', { child: true })], totalFils: 0 })).toThrow()
  })
})

describe('changing who had what', () => {
  const dish = line('mezze', 6_000)
  const plan = { people: table, sharing: {} as Record<string, string[]> }

  it('takes a person off a dish, and gives it back to all when nobody is left', () => {
    const one = toggleSharer(plan, dish, 'omar')
    expect(one.sharing).toEqual({ mezze: ['sara'] })
    expect(toggleSharer(one, dish, 'sara').sharing).toEqual({})
    expect(toggleSharer(one, dish, 'omar').sharing).toEqual({ mezze: ['sara', 'omar'] })
  })

  it('removes a person from the table and their lines, but never the last who pays', () => {
    const named = toggleSharer(plan, dish, 'omar')
    const without = removePerson(named, 'sara')
    expect(without.people.map((p) => p.id)).toEqual(['omar', 'lina'])
    expect(without.sharing).toEqual({})
    expect(removePerson(without, 'omar')).toBe(without)
  })
})
