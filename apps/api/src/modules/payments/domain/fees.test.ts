import { describe, expect, it } from 'vitest'
import { checkPayout, type FeeRule, type MoneyIn, ruleFor } from './fees.ts'

const rule = (over: Partial<FeeRule> = {}): FeeRule => ({
  method: 'online',
  provider: '',
  scheme: null,
  area: null,
  rateBp: 250,
  fixedFils: 100,
  payoutDays: 3,
  ...over,
})
const paid = (over: Partial<MoneyIn> = {}): MoneyIn => ({
  id: 'p',
  method: 'online',
  provider: 'telr',
  scheme: 'visa',
  area: 'domestic',
  amountFils: 10_000,
  ...over,
})

describe('the agreed fee', () => {
  const general = rule()
  const amex = rule({ scheme: 'amex', rateBp: 350 })
  const telr = rule({ provider: 'Telr', rateBp: 200 })
  const abroad = rule({ area: 'international', rateBp: 300 })

  it('is the rule that says the most about the payment', () => {
    const rules = [general, amex, telr, abroad]
    expect(ruleFor(rules, paid())).toBe(telr)
    expect(ruleFor(rules, paid({ provider: 'stripe', scheme: 'amex' }))).toBe(amex)
    expect(ruleFor(rules, paid({ provider: 'stripe', area: 'international' }))).toBe(abroad)
    expect(ruleFor(rules, paid({ method: 'card' }))).toBeNull()
  })

  it('does not guess what an unknown card would cost', () => {
    expect(ruleFor([amex], paid({ scheme: null }))).toBeNull()
  })
})

describe('a payout', () => {
  const two = [paid(), paid({ id: 'q', amountFils: 20_000 })]
  // 2.5% of 300.00 and 1.00 twice.
  const agreed = 250 + 100 + 500 + 100

  it('that fits claims nothing, also with a fils of rounding', () => {
    expect(checkPayout(two, [rule()], { feeFils: agreed + 2, feeVatFils: 48 })).toEqual({
      expectedFeeFils: agreed,
      notCovered: 0,
      overFils: 0,
    })
  })

  it('that kept too much says how much, with the VAT on it', () => {
    expect(checkPayout(two, [rule()], { feeFils: agreed + 400, feeVatFils: 68 }).overFils).toBe(420)
    expect(checkPayout(two, [rule()], { feeFils: agreed + 400, feeVatFils: 0 }).overFils).toBe(400)
  })

  it('with a payment no rule covers claims nothing', () => {
    expect(
      checkPayout([...two, paid({ method: 'card' })], [rule()], { feeFils: 5_000, feeVatFils: 250 }),
    ).toMatchObject({ notCovered: 1, overFils: 0 })
  })
})
