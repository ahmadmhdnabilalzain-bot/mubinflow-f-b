import { describe, expect, it } from 'vitest'
import {
  computeTax,
  extractVat,
  type FeeProfile,
  mainSupplyCategory,
  STANDALONE_RESTAURANT,
  type TaxableLine,
} from '../src/index.ts'

const line = (id: string, amountFils: number, extra: Partial<TaxableLine> = {}): TaxableLine => ({
  id,
  amountFils,
  vatCategory: 'S',
  chargeable: true,
  ...extra,
})
const hotel: FeeProfile = {
  vatBp: 500,
  serviceChargeBp: 1000,
  municipalityFeeBp: 700,
  feeOnServiceCharge: false,
  vatOnFee: true,
  priceBasis: 'exclusive',
}

describe('standalone restaurant', () => {
  it('takes 5/105 out of a VAT-inclusive price', () => {
    const r = computeTax([line('a', 10500)], STANDALONE_RESTAURANT)
    expect(r).toMatchObject({ netFils: 10000, vatFils: 500, totalFils: 10500 })
    expect(extractVat(10500)).toEqual({ netFils: 10000, vatFils: 500 })
  })

  it('keeps the menu price exact for every amount up to AED 50', () => {
    for (let price = 1; price <= 5000; price++) {
      const r = computeTax([line('a', price)], STANDALONE_RESTAURANT)
      expect(r.totalFils).toBe(price)
      expect(r.vatFils).toBe(Math.round((price * 5) / 105))
    }
  })
})

describe('hotel outlet: AED 100, service 10%, fee 7%, VAT 5% (research file 01, section 3.3)', () => {
  it.each([
    [false, false, 700, 550, 12250],
    [false, true, 700, 585, 12285],
    [true, false, 770, 550, 12320],
    [true, true, 770, 589, 12359],
  ])('fee on service %s, VAT on fee %s', (feeOnServiceCharge, vatOnFee, fee, vat, total) => {
    const r = computeTax([line('a', 10000)], { ...hotel, feeOnServiceCharge, vatOnFee })
    expect(r.serviceChargeFils).toBe(1000)
    expect(r.municipalityFeeFils).toBe(fee)
    expect(r.vatFils).toBe(vat)
    expect(r.totalFils).toBe(total)
  })

  it('unpacks an all-inclusive price back to the same parts', () => {
    const r = computeTax([line('a', 12285)], { ...hotel, priceBasis: 'all_inclusive' })
    expect(r).toMatchObject({
      netFils: 10000,
      serviceChargeFils: 1000,
      municipalityFeeFils: 700,
      vatFils: 585,
      totalFils: 12285,
    })
  })

  it('adds service and fee on top of a VAT-inclusive price', () => {
    const r = computeTax([line('a', 10500)], { ...hotel, priceBasis: 'vat_inclusive' })
    expect(r).toMatchObject({ netFils: 10000, vatFils: 585, totalFils: 12285 })
  })
})

describe('invariants', () => {
  const bases: FeeProfile['priceBasis'][] = ['all_inclusive', 'vat_inclusive', 'exclusive']
  it.each(bases)('%s: parts add up, lines add up, all-inclusive totals never move', (priceBasis) => {
    let seed = 42
    const next = (max: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648
      return seed % max
    }
    for (let i = 0; i < 2000; i++) {
      const lines = Array.from({ length: 1 + next(8) }, (_, n) =>
        line(String(n), next(20000), {
          vatCategory: next(10) === 0 ? 'Z' : 'S',
          chargeable: next(10) !== 0,
        }),
      )
      const r = computeTax(lines, {
        ...hotel,
        priceBasis,
        feeOnServiceCharge: next(2) === 0,
        vatOnFee: next(2) === 0,
      })
      expect(r.totalFils).toBe(r.netFils + r.serviceChargeFils + r.municipalityFeeFils + r.vatFils)
      expect(r.lines.reduce((s, l) => s + l.netFils, 0)).toBe(r.netFils)
      expect(r.vatBreakdown.reduce((s, b) => s + b.vatFils, 0)).toBe(r.vatFils)
      if (priceBasis === 'all_inclusive') {
        expect(r.totalFils).toBe(lines.reduce((s, l) => s + l.amountFils, 0))
      }
    }
  })

  it('mirrors a sale exactly when it is credited', () => {
    const sale = computeTax([line('a', 3333), line('b', 4999)], hotel)
    const credit = computeTax([line('a', -3333), line('b', -4999)], hotel)
    expect(credit.totalFils).toBe(-sale.totalFils)
    expect(credit.vatFils).toBe(-sale.vatFils)
  })

  it('does not put service charge, fee or VAT on a gift card', () => {
    const r = computeTax([line('a', 10000, { vatCategory: 'O', chargeable: false })], hotel)
    expect(r).toMatchObject({ netFils: 10000, serviceChargeFils: 0, municipalityFeeFils: 0, vatFils: 0 })
  })
})

describe('the main part of a set', () => {
  it('is the category with the largest value, the standard one between equals', () => {
    const part = (vatCategory: 'S' | 'Z', valueFils: number) => ({ vatCategory, valueFils })
    expect(mainSupplyCategory([part('S', 900), part('Z', 600), part('Z', 600)])).toBe('Z')
    expect(mainSupplyCategory([part('Z', 500), part('S', 500)])).toBe('S')
    expect(mainSupplyCategory([])).toBeNull()
  })
})
