import { SpendRule } from '@mubinflow/contracts'
import { describe, expect, it } from 'vitest'
import { amountsOf, firstRule, type SpendQuestion, spendTerms } from './spend.ts'

const id = (n: number) => `00000000-0000-7000-8000-00000000000${n}`
const rule = (n: number, values: object) => SpendRule.parse({ id: id(n), ...values })
const q = (more: Partial<SpendQuestion> = {}): SpendQuestion => ({
  tableIds: [id(1)],
  areaIds: [id(2)],
  weekday: 5,
  minutes: 21 * 60,
  party: 4,
  eventNight: false,
  ...more,
})

describe('which rule a booking falls under', () => {
  const rules = [
    rule(3, { tableIds: [id(1)], days: [5], from: '20:00', to: '02:00', minSpendFils: 100_000 }),
    rule(4, { areaIds: [id(2)], minParty: 6, depositFils: 5_000, perPerson: true }),
    rule(5, { eventNight: 'only', minSpendFils: 50_000 }),
  ]

  it('takes the first that fits by table, day, time, party and night', () => {
    expect(firstRule(rules, q())?.id).toBe(id(3))
    expect(firstRule(rules, q({ minutes: 25 * 60 }))?.id).toBe(id(3))
    expect(firstRule(rules, q({ minutes: 19 * 60 }))).toBeUndefined()
    expect(firstRule(rules, q({ weekday: 1, party: 6 }))?.id).toBe(id(4))
    expect(firstRule(rules, q({ tableIds: [id(9)], eventNight: true }))?.id).toBe(id(5))
    expect(firstRule(rules, q({ tableIds: [id(9)], areaIds: [id(9)] }))).toBeUndefined()
  })

  it('asks nothing when no rule fits and the table has no price of the night', () => {
    expect(spendTerms([], q(), null)).toBeNull()
  })

  it('works out what is paid: nothing, a deposit, or everything ahead', () => {
    const minimum = spendTerms([rule(3, { minSpendFils: 100_000 })], q(), null)
    expect(minimum && amountsOf(minimum, 4)).toMatchObject({ minSpendFils: 100_000, payFils: 0 })
    const deposit = spendTerms([rule(3, { depositFils: 2_500, perPerson: true, feeFils: 2_500 })], q(), null)
    expect(deposit && amountsOf(deposit, 4)).toMatchObject({ payFils: 10_000, feeFils: 10_000 })
    const ahead = spendTerms([rule(3, { minSpendFils: 30_000, perPerson: true, prepay: true })], q(), null)
    expect(ahead && amountsOf(ahead, 4)).toMatchObject({ payFils: 120_000, minSpendFils: 120_000 })
    // A fee is never more than what was paid.
    const small = spendTerms([rule(3, { depositFils: 1_000, feeFils: 5_000 })], q(), null)
    expect(small && amountsOf(small, 4)).toMatchObject({ payFils: 1_000, feeFils: 1_000 })
  })

  it('takes the price of a night for its table, and keeps what was agreed while the rule still fits', () => {
    const night = { minSpendFils: 25_000, perPerson: true }
    const terms = spendTerms([], q(), night)
    expect(terms && amountsOf(terms, 4).minSpendFils).toBe(100_000)
    const old = spendTerms([rule(3, { minSpendFils: 100_000 })], q(), null)
    const dearer = [rule(3, { minSpendFils: 200_000 })]
    expect(spendTerms(dearer, q(), null, old)?.minSpendFils).toBe(100_000)
    expect(spendTerms([rule(4, { minSpendFils: 200_000 })], q(), null, old)?.minSpendFils).toBe(200_000)
  })

  it('refuses paying everything ahead with nothing to pay', () => {
    expect(() => rule(3, { prepay: true })).toThrow()
  })
})
