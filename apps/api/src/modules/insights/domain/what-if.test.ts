import { describe, expect, it } from 'vitest'
import { outcome } from './what-if.ts'

const sold = { qty: 100_000, netFils: 400_000, costFils: 1_000, costIfFils: 1_000 }

describe('what if', () => {
  it('changes nothing when nothing changes', () => {
    expect(outcome(sold, 0)).toMatchObject({ priceFils: 4_000, marginBp: 7_500, changeFils: 0 })
  })

  it('takes a dearer ingredient off the profit', () => {
    expect(outcome({ ...sold, costIfFils: 1_100 }, 0)).toMatchObject({
      marginIfBp: 7_250,
      changeFils: -10_000,
    })
  })

  it('adds a price rise to the profit, if as many are sold', () => {
    expect(outcome(sold, 500)).toMatchObject({ priceIfFils: 4_200, changeFils: 20_000 })
  })
})
