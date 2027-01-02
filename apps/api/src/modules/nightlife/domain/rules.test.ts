import { globSync } from 'node:fs'
import { featureOfApi, featureOfPage } from '@mubinflow/contracts'
import { describe, expect, it } from 'vitest'
import {
  commission,
  creditLeft,
  firstEntries,
  fits,
  headcount,
  minimumSpend,
  pastCutoff,
  placesLeft,
  remainingSpend,
  shortfallPrice,
  topUpPrice,
} from './rules.ts'

const move = (direction: 'in' | 'out', people: number, reentry = false) => ({ direction, people, reentry })

describe('the door', () => {
  it('counts who is inside and who is new', () => {
    const night = [move('in', 4), move('out', 1), move('in', 1, true), move('in', 2)]
    expect(headcount(night)).toBe(6)
    expect(firstEntries(night)).toBe(6)
  })

  it('never shows fewer than nobody', () => {
    expect(headcount([move('in', 1), move('out', 3)])).toBe(0)
  })

  it('fills to capacity and no further', () => {
    expect(fits(98, 2, 100)).toBe(true)
    expect(fits(99, 2, 100)).toBe(false)
  })

  it('counts the guest and their plus-ones', () => {
    expect(placesLeft(3, 0)).toBe(4)
    expect(placesLeft(3, 4)).toBe(0)
  })

  it('is late only after the cut-off', () => {
    const cutoff = '2027-01-01T20:00:00+04:00'
    expect(pastCutoff(cutoff, new Date('2027-01-01T19:59:00+04:00'))).toBe(false)
    expect(pastCutoff(cutoff, new Date('2027-01-01T20:01:00+04:00'))).toBe(true)
    expect(pastCutoff(null, new Date())).toBe(false)
  })
})

describe('money', () => {
  it('asks a table or each person for the minimum', () => {
    expect(minimumSpend({ minSpendFils: 200_000, perPerson: false }, 6)).toBe(200_000)
    expect(minimumSpend({ minSpendFils: 30_000, perPerson: true }, 6)).toBe(180_000)
    expect(remainingSpend(180_000, 190_000)).toBe(0)
  })

  it('scales a shortfall so that charges on top land on the minimum', () => {
    expect(shortfallPrice(10_000, 0, 0)).toBe(10_000)
    // 10% of charges on top: a line of 9091 becomes 10000.
    expect(shortfallPrice(10_000, 11_000, 10_000)).toBe(9_091)
    expect(shortfallPrice(10_000, 10_000, 10_000)).toBe(10_000)
  })

  it('moves a top-up with what the table has spent', () => {
    // 400 short, then 400 ordered on top: the line goes. One bottle taken back: it returns.
    expect(topUpPrice(40_000, 120_000, 160_000, 160_000)).toBe(0)
    expect(topUpPrice(0, 120_000, 80_000, 80_000)).toBe(40_000)
    expect(topUpPrice(40_000, 120_000, 120_000, 120_000)).toBe(40_000)
    // With 10% of charges on top, 1,100 too much on the bill is 1,000 less on the line.
    expect(topUpPrice(5_000, 11_000, 12_100, 11_000)).toBe(4_000)
  })

  it('pays a promoter per guest and a share of the tables', () => {
    expect(commission({ perGuestFils: 2_000, spendBp: 1_000 }, 12, 250_000)).toBe(49_000)
    expect(commission({ perGuestFils: 0, spendBp: 333 }, 0, 100)).toBe(3)
  })

  it('does not let credit go below nothing', () => {
    expect(creditLeft(5_000, 2_000)).toBe(3_000)
    expect(creditLeft(5_000, 9_000)).toBe(0)
  })
})

describe('the nightlife add-on', () => {
  it('covers every night screen, so a plan without it shows none of them', () => {
    const pages = globSync('apps/web/src/pages/*/{night*,door,bar,vip,shisha,cloakroom}/route.ts')
    expect(pages.length).toBeGreaterThanOrEqual(8)
    for (const path of [
      'nights',
      'nights/:id',
      'settings/nightlife',
      'pos/door',
      'pos/bar',
      'pos/vip',
      'pos/shisha',
      'pos/cloakroom',
    ]) {
      expect(featureOfPage(path), path).toBe('nightlife')
    }
    expect(featureOfApi('/nightlife/tabs')).toBe('nightlife')
  })
})
