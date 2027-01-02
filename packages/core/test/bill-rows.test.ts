import { describe, expect, it } from 'vitest'
import { billRows } from '../src/bill-rows.ts'
import { computeTax, type FeeProfile, STANDALONE_RESTAURANT } from '../src/tax.ts'

const charged: FeeProfile = {
  ...STANDALONE_RESTAURANT,
  serviceChargeBp: 1_000,
  municipalityFeeBp: 700,
  priceBasis: 'vat_inclusive',
}
const lines = [13_600, 6_400].map((amountFils, i) => ({
  id: String(i),
  amountFils,
  vatCategory: 'S' as const,
  chargeable: true,
}))
const bill = (profile: FeeProfile, roundingFils = 0, discountFils = 0) => {
  const tax = computeTax(lines, profile)
  return billRows({ ...tax, roundingFils, discountFils, totalFils: tax.totalFils + roundingFils }, 20_000)
}
const sum = (rows: { fils: number }[]) => rows.reduce((s, r) => s + r.fils, 0)

describe('what stands under the prices on a bill', () => {
  it('adds up to the total where service charge and fee come on top, with their VAT', () => {
    const { added } = bill(charged)
    expect(added.map((r) => r.key)).toEqual(['service', 'municipality', 'vat'])
    expect(20_000 + sum(added)).toBe(computeTax(lines, charged).totalFils)
  })

  it('leaves the cash rounding to its own row', () => {
    expect(bill(charged, 9).added).toEqual(bill(charged).added)
  })

  it('names charges that are inside the prices without adding them again', () => {
    const { added, included } = bill({ ...charged, priceBasis: 'all_inclusive' })
    expect(added).toEqual([])
    expect(included.map((r) => r.key)).toEqual(['service', 'municipality'])
  })

  it('names a discount that the prices already carry without taking it off again', () => {
    expect(bill(STANDALONE_RESTAURANT, 0, 500)).toEqual({
      added: [],
      included: [{ key: 'discount', fils: 500 }],
    })
  })
})
