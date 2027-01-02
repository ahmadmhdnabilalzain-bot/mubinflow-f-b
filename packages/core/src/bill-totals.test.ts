import { expect, it } from 'vitest'
import { totalsGap } from './bill-totals.ts'

it('reports totals that do not add up, and ignores a few fils of rounding', () => {
  const lines = [
    { netFils: 10_000, vatFils: 500 },
    { netFils: 2_000, vatFils: 100 },
  ]
  expect(totalsGap(lines, { netFils: 12_000, vatFils: 600, totalFils: 12_603 })).toEqual([])
  expect(totalsGap(lines, { netFils: 13_000, vatFils: null, totalFils: 13_650 })).toEqual([
    { what: 'net', linesFils: 12_000, printedFils: 13_000 },
    { what: 'total', linesFils: 12_600, printedFils: 13_650 },
  ])
})
