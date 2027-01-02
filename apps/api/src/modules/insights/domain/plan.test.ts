import { describe, expect, it } from 'vitest'
import { newBranch, otherHours, otherWages, salesToCover, type Weeks } from './plan.ts'

// Sales 100,000; ingredients 30%; staff 28,000; other 20,000.
const weeks: Weeks = { salesFils: 100_000, foodFils: 30_000, staffFils: 28_000, otherFils: 20_000 }
const hours = (added: number, hoursSalesFils: number | null) =>
  otherHours({ weeks, tradingDays: 28, hoursSelling: 14, added, hoursSalesFils })

describe('other opening hours', () => {
  it('sets what an earlier hour might sell against its wages and ingredients', () => {
    expect(hours(1, 5_000)).toEqual({
      changeFils: 5_000 - 1_500 - 2_000,
      salesChangeFils: 5_000,
      staffChangeFils: 2_000,
      breakEvenPerDayFils: 102,
    })
  })

  it('guesses no sales when nothing says what the hours would sell, only what they must take', () => {
    expect(hours(1, null)).toEqual({
      changeFils: null,
      salesChangeFils: null,
      staffChangeFils: 2_000,
      breakEvenPerDayFils: 102,
    })
  })

  it('counts the sales given up and the wages saved when opening later', () => {
    expect(hours(-2, 3_000)).toMatchObject({
      changeFils: -3_000 + 900 + 4_000,
      salesChangeFils: -3_000,
      staffChangeFils: -4_000,
    })
  })
})

describe('other wages', () => {
  it('says what a rise costs and what would pay for it', () => {
    expect(otherWages(weeks, 1_000)).toEqual({ costFils: 2_800, moreSalesFils: 4_000, priceBp: 280 })
  })

  it('names no sales that would cover it when ingredients cost more than they sell', () => {
    expect(salesToCover(100, { ...weeks, foodFils: 120_000 })).toBeNull()
  })
})

describe('one more branch', () => {
  it('takes a share of the other branch and its own rent', () => {
    const plan = newBranch({ like: weeks, sizeBp: 5_000, otherFils: 8_000, setUpFils: 100_000 })
    expect(plan).toMatchObject({ salesFils: 50_000, foodFils: 15_000, staffFils: 14_000, leftFils: 13_000 })
    // 13,000 in four weeks is about 14,122 a month.
    expect(plan.paybackMonths).toBe(8)
  })

  it('never pays back a branch that leaves nothing', () => {
    expect(
      newBranch({ like: weeks, sizeBp: 10_000, otherFils: 60_000, setUpFils: 1 }).paybackMonths,
    ).toBeNull()
  })
})
