import { describe, expect, it } from 'vitest'
import { addDays, businessDay, daysBetween, newId, readableQty, toMilli } from '../src/index.ts'

describe('business day', () => {
  it('puts a 2 a.m. nightclub sale on the night before', () => {
    const twoAmDubai = new Date('2027-01-01T22:00:00Z') // 2 January, 02:00 in Dubai
    expect(businessDay(twoAmDubai, 5)).toBe('2027-01-01')
    expect(businessDay(twoAmDubai, 0)).toBe('2027-01-02')
  })
  it('counts days', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02')
    expect(daysBetween('2026-12-30', '2027-01-02')).toBe(3)
  })
})

describe('ids and units', () => {
  it('creates ids that sort by time', () => {
    const a = newId(1_000)
    const b = newId(2_000)
    expect(a < b).toBe(true)
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  })
  it('converts units exactly', () => {
    expect(toMilli('1.25', 'kg')).toBe(1_250_000)
    expect(toMilli(0.1, 'l')).toBe(100_000)
    expect(readableQty(1_500_000, 'g')).toEqual({ value: 1.5, unit: 'kg' })
  })
})
