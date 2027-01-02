import { describe, expect, it } from 'vitest'
import { type EarnTerms, earned, expired, expiryDay, isBirthday, openLots, tierFor } from './loyalty.ts'

const terms: EarnTerms = {
  pointsPerAed: 1,
  pointValueFils: 5,
  multiplierBp: 10_000,
  expiresOn: null,
  cards: [{ rewardId: 'coffee', menuItemIds: ['latte'], cost: 9, valueFils: 1_800 }],
}
const line = (lineId: string, menuItemId: string, qty: number, amountFils: number) => ({
  lineId,
  menuItemId,
  qty,
  soldBy: 'portion',
  amountFils,
})
const invoice = {
  totalFils: 9_950,
  lines: [line('a', 'latte', 3_000, 6_000), line('b', 'cake', 1_000, 3_950), line('c', 'latte', 1_000, 0)],
}

describe('earning', () => {
  it('gives whole points for what was spent and stamps for what was paid for', () => {
    expect(earned(terms, invoice, [])).toEqual([
      { rewardId: null, amount: 99, valueFils: 495 },
      { rewardId: 'coffee', amount: 3, valueFils: 600 },
    ])
    expect(earned({ ...terms, multiplierBp: 15_000 }, invoice, [])[0]?.amount).toBe(149)
    expect(earned({ ...terms, pointsPerAed: 0.5 }, invoice, [])[0]?.amount).toBe(49)
  })

  it('takes back exactly what a refund covers', () => {
    const credit = { totalFils: 2_000, lines: [{ lineId: 'a', qty: 1_000 }] }
    expect(earned(terms, invoice, [credit]).map((e) => e.amount)).toEqual([79, 2])
    const everything = {
      totalFils: 9_950,
      lines: invoice.lines.map((l) => ({ lineId: l.lineId, qty: l.qty })),
    }
    expect(earned(terms, invoice, [everything]).map((e) => e.amount)).toEqual([0, 0])
  })
})

describe('expiry', () => {
  const entry = (amount: number, expiresOn: string | null = null) => ({
    amount,
    valueFils: amount * 5,
    expiresOn,
  })

  it('spends what expires first, so only what is left expires', () => {
    const entries = [entry(100, '2027-03-31'), entry(50, '2027-06-30'), entry(-80), entry(10)]
    expect(expired(entries, '2027-03-31')).toEqual({ amount: 0, valueFils: 0 })
    expect(expired(entries, '2027-04-01')).toEqual({ amount: 20, valueFils: 100 })
    // Running it again after the expiry was written down does nothing.
    expect(expired([...entries, entry(-20)], '2027-04-01').amount).toBe(0)
    expect(openLots([...entries, entry(-20)]).map((l) => l.amount)).toEqual([50, 10])
  })

  it('counts months without spilling into the next one', () => {
    expect(expiryDay('2027-01-31', 1)).toBe('2027-02-28')
    expect(expiryDay('2027-03-15', 12)).toBe('2028-03-15')
    expect(expiryDay('2027-03-15', 0)).toBeNull()
  })
})

describe('tiers and birthdays', () => {
  const tiers = [
    { name: 'Silver', minYearFils: 100_000, multiplierBp: 12_500 },
    { name: 'Gold', minYearFils: 500_000, multiplierBp: 20_000 },
  ]
  it('picks the highest tier reached', () => {
    expect(tierFor(tiers, 99_999)).toBeNull()
    expect(tierFor(tiers, 100_000)?.name).toBe('Silver')
    expect(tierFor(tiers, 900_000)?.name).toBe('Gold')
  })
  it('keeps 29 February birthdays in other years', () => {
    expect(isBirthday({ month: 2, day: 29 }, '2027-02-28')).toBe(true)
    expect(isBirthday({ month: 2, day: 29 }, '2028-02-28')).toBe(false)
    expect(isBirthday({ month: 2, day: 29 }, '2028-02-29')).toBe(true)
  })
})
