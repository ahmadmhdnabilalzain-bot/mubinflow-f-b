import { describe, expect, it } from 'vitest'
import { analyseEnergy, type MeterReading, nights } from './energy.ts'

/** UAE times; `02T23` is 23:00 on 2 January. */
const reading = (time: string, units: number, moment: MeterReading['moment']): MeterReading => ({
  at: `2027-01-${time}:00:00+04:00`,
  valueMilli: units * 1_000,
  moment,
})
const sales = (entries: Record<number, number>) => Array.from({ length: 24 }, (_, h) => entries[h] ?? 0)

describe('nights from meter readings', () => {
  it('pairs a lock-up with the next opening', () => {
    expect(nights([reading('02T23', 100, 'closing'), reading('03T07', 140, 'opening')])).toEqual([
      { fromHour: 23, toHour: 7, hours: 8, unitsMilli: 40_000 },
    ])
  })

  it('leaves out a forgotten reading, a changed meter and two days apart', () => {
    expect(nights([reading('02T23', 100, 'closing'), reading('03T23', 160, 'closing')])).toEqual([])
    expect(nights([reading('02T23', 100, 'closing'), reading('03T07', 5, 'opening')])).toEqual([])
    expect(nights([reading('02T23', 100, 'closing'), reading('05T07', 190, 'opening')])).toEqual([])
    expect(nights([reading('02T07', 100, 'opening'), reading('02T23', 160, 'closing')])).toEqual([])
    // Pressed twice on the way out.
    expect(nights([reading('02T23', 100, 'closing'), reading('03T00', 101, 'opening')])).toEqual([])
  })
})

describe('energy against sales', () => {
  // 10 days, AED 2,400 for 2,400 units: AED 1 a unit, AED 240 a day.
  const bill = { costFils: 240_000, unitsMilli: 2_400_000, days: 10 }

  it('spreads the bill evenly until the meter is read, and says so by giving no night figure', () => {
    const found = analyseEnergy({ ...bill, salesByHour: sales({ 13: 1_000_000 }), nights: [] })
    expect(found).toMatchObject({ perDayFils: 24_000, shareOfSalesBp: 2_400, closedPerDayFils: null })
    expect(found.hours[13]).toEqual({ hour: 13, costFils: 1_000, salesFils: 100_000, closed: false })
    expect(found.hours[3]).toEqual({ hour: 3, costFils: 1_000, salesFils: 0, closed: false })
  })

  it('measures what runs while shut and gives the rest to the open hours', () => {
    // 8 hours shut use 40 units: 5 an hour, AED 40 a night.
    const night = nights([reading('02T23', 100, 'closing'), reading('03T07', 140, 'opening')])
    const found = analyseEnergy({ ...bill, salesByHour: sales({}), nights: night })
    expect(found).toMatchObject({ closedPerDayFils: 4_000, closedShareBp: 1_667, shareOfSalesBp: null })
    expect(found.hours[23]).toMatchObject({ closed: true, costFils: 500 })
    expect(found.hours[7]).toMatchObject({ closed: false, costFils: 1_250 })
  })

  it('never puts more than the bill on the nights', () => {
    const night = nights([reading('02T23', 0, 'closing'), reading('03T07', 900, 'opening')])
    const found = analyseEnergy({ ...bill, salesByHour: sales({}), nights: night })
    expect(found).toMatchObject({ closedPerDayFils: 24_000, closedShareBp: 10_000 })
    expect(found.hours[12]?.costFils).toBe(0)
  })
})
