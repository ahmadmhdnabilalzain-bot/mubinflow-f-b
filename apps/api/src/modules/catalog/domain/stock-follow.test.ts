import { describe, expect, it } from 'vitest'
import { offByStock, type StockFacts } from './stock-follow.ts'

const follow = { enabled: true, reserve: 1, packaging: false }
const facts = (change: Partial<StockFacts> = {}): StockFacts => ({
  portions: 0,
  portionsPacked: 0,
  freshAt: '2027-01-01T08:00:00Z',
  asked: false,
  agreed: false,
  ...change,
})

describe('whether stock takes a dish off the menu', () => {
  it('does when fewer portions than the reserve are left', () => {
    expect(offByStock(follow, facts(), false, null)).toBe(true)
    expect(offByStock(follow, facts({ portions: 1 }), false, null)).toBe(false)
    expect(offByStock({ ...follow, reserve: 3 }, facts({ portions: 2 }), false, null)).toBe(true)
    expect(offByStock({ ...follow, reserve: 3 }, facts({ portions: 3 }), false, null)).toBe(false)
  })

  it('counts packaging only where wanted', () => {
    const boxes = facts({ portions: 5, portionsPacked: 0 })
    expect(offByStock(follow, boxes, false, null)).toBe(false)
    expect(offByStock({ ...follow, packaging: true }, boxes, false, null)).toBe(true)
  })

  it('leaves alone what stock says nothing about, dishes that never follow, and a switched off branch', () => {
    expect(offByStock(follow, facts({ portions: null }), false, null)).toBe(false)
    expect(offByStock(follow, facts(), true, null)).toBe(false)
    expect(offByStock({ ...follow, enabled: false }, facts(), false, null)).toBe(false)
  })

  it('waits for a person where one is asked', () => {
    expect(offByStock(follow, facts({ asked: true }), false, null)).toBe(false)
    expect(offByStock(follow, facts({ asked: true, agreed: true }), false, null)).toBe(true)
  })

  it('takes a person at their word until the next delivery or count', () => {
    expect(offByStock(follow, facts(), false, '2027-01-01T09:00:00Z')).toBe(false)
    expect(
      offByStock(follow, facts({ freshAt: '2027-01-01T10:00:00Z' }), false, '2027-01-01T09:00:00Z'),
    ).toBe(true)
  })
})
