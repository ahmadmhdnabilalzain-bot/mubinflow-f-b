import { describe, expect, it } from 'vitest'
import { billRows, computeTax, type FeeProfile, STANDALONE_RESTAURANT } from '../src/index.ts'

const lines = [13_600, 6_400].map((amountFils, i) => ({
  id: String(i),
  amountFils,
  vatCategory: 'S' as const,
  chargeable: true,
}))
const sum = (values: readonly { fils: number }[]) => values.reduce((s, v) => s + v.fils, 0)

const rowsFor = (change: Partial<FeeProfile>) => {
  const tax = computeTax(lines, { ...STANDALONE_RESTAURANT, ...change })
  return { tax, rows: billRows(20_000, { ...tax, discountFils: 0, roundingFils: 0 }) }
}
const HOTEL = { serviceChargeBp: 1000, municipalityFeeBp: 700 }

describe('what is on a bill under its lines', () => {
  it('adds up to the total however the prices are written', () => {
    for (const priceBasis of ['all_inclusive', 'vat_inclusive', 'exclusive'] as const) {
      for (const charges of [{}, HOTEL, { ...HOTEL, vatOnFee: true, feeOnServiceCharge: true }]) {
        const { tax, rows } = rowsFor({ priceBasis, ...charges })
        expect(20_000 + sum(rows.added)).toBe(tax.totalFils)
      }
    }
  })

  it('shows charges added on top as their own rows, with the VAT on them', () => {
    const { tax, rows } = rowsFor({ priceBasis: 'vat_inclusive', ...HOTEL })
    expect(rows.added.map((r) => r.kind)).toEqual(['service', 'municipality', 'vat'])
    expect(rows.added[0]?.fils).toBe(tax.serviceChargeFils)
    expect(rows.included).toEqual([])
  })

  it('says which charges are inside the prices, and adds nothing for them', () => {
    const { rows } = rowsFor({ priceBasis: 'all_inclusive', ...HOTEL })
    expect(rows.added).toEqual([])
    expect(rows.included.map((r) => r.kind)).toEqual(['service', 'municipality'])
  })

  it('has nothing to say for a plain restaurant', () => {
    expect(rowsFor({}).rows).toEqual({ added: [], included: [], discountFils: 0 })
  })

  it('shows what rounding to the coin did', () => {
    const rows = billRows(2_003, {
      discountFils: 0,
      serviceChargeFils: 0,
      municipalityFeeFils: 0,
      roundingFils: -3,
      totalFils: 2_000,
    })
    expect(rows.added).toEqual([{ kind: 'rounding', fils: -3 }])
  })
})

// Kept from till-faults, which had built the same rule: what these check, the rule above must keep doing.
describe('cash rounding and discounts', () => {
  const charged = { ...STANDALONE_RESTAURANT, ...HOTEL, priceBasis: 'vat_inclusive' as const }
  const rows = (roundingFils: number, discountFils: number, profile: FeeProfile = charged) => {
    const tax = computeTax(lines, profile)
    const totals = { ...tax, roundingFils, discountFils, totalFils: tax.totalFils + roundingFils }
    return billRows(20_000, totals)
  }

  it('leaves the cash rounding to its own row, without changing the charges', () => {
    expect(rows(9, 0).added).toEqual([...rows(0, 0).added, { kind: 'rounding', fils: 9 }])
  })

  it('names a discount that the prices already carry without taking it off again', () => {
    expect(rows(0, 500, STANDALONE_RESTAURANT)).toEqual({ added: [], included: [], discountFils: 500 })
  })
})
