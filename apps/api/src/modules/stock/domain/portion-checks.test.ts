import { describe, expect, it } from 'vitest'
import { tally } from './portion-checks.ts'

describe('plates on the scale', () => {
  it('says how far from the recipe they were, over all of them together', () => {
    expect(
      tally([
        { expectedQty: 200_000, weighedQty: 240_000 },
        { expectedQty: 200_000, weighedQty: 200_000 },
      ]),
    ).toEqual({ checks: 2, overBp: 1_000, extraQty: 40_000 })
    expect(tally([{ expectedQty: 100_000, weighedQty: 90_000 }]).overBp).toBe(-1_000)
    expect(tally([])).toEqual({ checks: 0, overBp: 0, extraQty: 0 })
  })
})
