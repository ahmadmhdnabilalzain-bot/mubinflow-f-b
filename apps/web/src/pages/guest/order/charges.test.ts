import type { GuestCharges } from '@mubinflow/contracts'
import { describe, expect, it } from 'vitest'
import words from '../../../shared/i18n/locales/guest/en.json' with { type: 'json' }
import { notices, payable, priced, tipFils, vatIsAdded } from './charges.ts'

const charges = (change: Partial<GuestCharges> = {}): GuestCharges => ({
  serviceChargeBp: 1_000,
  municipalityFeeBp: 700,
  vatBp: 500,
  priceBasis: 'exclusive',
  feeOnServiceCharge: false,
  vatOnFee: false,
  ...change,
})
const dish = { amountFils: 10_000, noVat: false }

describe('the charges on the basket', () => {
  it('never says a charge is added where the prices include everything', () => {
    const said = notices(charges({ priceBasis: 'all_inclusive' })).map(([key]) => key)
    expect(said).toEqual(['charge.service_included', 'charge.municipality_included', 'charge.vat_included'])
    expect(notices(charges({ priceBasis: 'vat_inclusive' })).map(([key]) => key)).toEqual([
      'charge.service_added',
      'charge.municipality_added',
      'charge.vat_included',
    ])
  })

  it('says VAT is added only where it is not in the prices (D1)', () => {
    expect(vatIsAdded('all_inclusive')).toBe(false)
    expect(vatIsAdded('vat_inclusive')).toBe(false)
    expect(vatIsAdded('exclusive')).toBe(true)
  })

  it('names the sum that will be billed, charges and all (D6)', () => {
    // 100.00 + 10.00 service + 7.00 fee + VAT on the dish and on the service.
    expect(payable([dish], charges(), 0)).toBe(12_250)
    // The price already holds everything.
    expect(payable([dish], charges({ priceBasis: 'all_inclusive' }), 0)).toBe(10_000)
    // Bringing it carries VAT where prices are without it, but no service charge or fee.
    expect(payable([dish], charges(), 1_000)).toBe(13_300)
  })
})

describe('the amounts shown before an order is confirmed (C3, C8)', () => {
  it('names the service charge, the municipality fee and VAT each as a sum', () => {
    expect(priced([dish], charges(), 1_000)).toMatchObject({
      serviceChargeFils: 1_000,
      municipalityFeeFils: 700,
      vatFils: 600,
      totalFils: 13_300,
    })
    // Inside the prices, they are still said.
    const inside = priced([dish], charges({ priceBasis: 'all_inclusive' }), 0)
    expect(inside.totalFils).toBe(10_000)
    expect(inside.serviceChargeFils).toBeGreaterThan(0)
    expect(inside.municipalityFeeFils).toBeGreaterThan(0)
    expect(inside.vatFils).toBeGreaterThan(0)
  })
})

describe('what a guest is told before ordering and after paying', () => {
  it('names the rate of every charge, not only the charge', () => {
    const said = notices(charges()).map(([key, { percent }]) =>
      words[key].replace('{percent}', String(percent)),
    )
    expect(said).toEqual(['10% service charge is added', '7% municipality fee is added', '5% VAT is added'])
  })

  it('names the tip, which is paid on top of the bill', () => {
    expect(tipFils([{ tipFils: 500 }, { tipFils: 0 }])).toBe(500)
  })
})
