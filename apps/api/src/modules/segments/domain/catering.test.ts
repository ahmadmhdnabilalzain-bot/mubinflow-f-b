import { describe, expect, it } from 'vitest'
import { depositDue, notYetInvoiced, partOf, quoteTotal } from './catering.ts'

const quoted = [
  { lineId: 'food', fils: 1_000_000 },
  { lineId: 'staff', fils: 33_333 },
  { lineId: 'tent', fils: 1 },
]

describe('invoicing a catering event in parts', () => {
  it('adds the parts up to the quote on every line', () => {
    const parts = [partOf(quoted, 310_000)]
    parts.push(partOf(notYetInvoiced(quoted, parts), 199_999))
    const rest = notYetInvoiced(quoted, parts)
    parts.push(
      partOf(
        rest,
        rest.reduce((s, r) => s + r.fils, 0),
      ),
    )
    for (const q of quoted) {
      const sum = parts
        .flat()
        .filter((s) => s.lineId === q.lineId)
        .reduce((s, x) => s + x.fils, 0)
      expect(sum).toBe(q.fils)
    }
    expect(parts[0]?.reduce((s, x) => s + x.fils, 0)).toBe(310_000)
    expect(notYetInvoiced(quoted, parts).every((r) => r.fils === 0)).toBe(true)
  })

  it('refuses more than is left and nothing at all', () => {
    expect(() => partOf(quoted, 2_000_000)).toThrow()
    expect(() => partOf(quoted, 0)).toThrow()
  })

  it('works out totals and the deposit', () => {
    expect(
      quoteTotal([
        { unitFils: 12_000, qty: 80 },
        { unitFils: 50_000, qty: 1 },
      ]),
    ).toBe(1_010_000)
    expect(depositDue(1_010_001, 5_000)).toBe(505_001)
  })
})
