import { labourRules } from '@mubinflow/uae-rules'
import { describe, expect, it } from 'vitest'
import type { RotaContext, RotaPerson, RotaShift } from './rota.ts'
import { swapEffect } from './swap.ts'

// Sunday 3 January 2027.
const week = '2027-01-03'
const person = (id: string, over: Partial<RotaPerson> = {}): RotaPerson => ({
  id,
  startDate: '2026-01-01',
  endDate: null,
  dailyHours: 8,
  birthDate: '1995-01-01',
  outdoor: false,
  job: 'waiter',
  healthCardExpiresOn: null,
  ...over,
})
const shift = (id: string, staffId: string, day: string, from = '10:00', to = '19:00'): RotaShift => ({
  id,
  staffId,
  day,
  from,
  to,
  breakMinutes: 60,
  job: 'waiter',
})
const context: RotaContext = {
  rules: labourRules(week),
  isRamadan: () => false,
  onLeave: () => false,
  alcoholBranch: false,
}
const pay = { monthlyWageFils: 416_000, weeklyHours: 48 }
const effect = (shifts: RotaShift[], over: Partial<Parameters<typeof swapEffect>[0]> = {}) =>
  swapEffect({
    week,
    shift: shifts[0] as RotaShift,
    from: person('a'),
    to: person('b'),
    shifts,
    context,
    pay: { from: pay, to: pay },
    ...over,
  })

describe('what a swap would change', () => {
  it('is nothing for somebody who is free that day', () => {
    expect(effect([shift('s', 'a', '2027-01-04')])).toEqual({
      warnings: [],
      needsAccept: false,
      overtimeMinutes: 0,
      restMinutes: null,
      costChangeFils: 0,
    })
  })

  it('warns when the taker would pass the day’s hours, and counts the premium', () => {
    const got = effect([shift('s', 'a', '2027-01-04', '19:00', '23:00'), shift('t', 'b', '2027-01-04')])
    expect(got.warnings.map((w) => [w.staffId, w.code])).toContainEqual(['b', 'over_day'])
    // Eight hours there already, three paid hours more.
    expect(got.overtimeMinutes).toBe(180)
    expect(got.costChangeFils).toBeGreaterThan(0)
    // The law allows two hours of overtime a day: the third has to be accepted knowingly.
    expect(got.needsAccept).toBe(true)
    // Within the two hours it is paid, not forbidden.
    const within = effect([shift('s', 'a', '2027-01-04', '19:00', '21:00'), shift('t', 'b', '2027-01-04')])
    expect(within.needsAccept).toBe(false)
  })

  it('says how short the night would be', () => {
    const got = effect([
      shift('s', 'a', '2027-01-05', '07:00', '15:00'),
      shift('t', 'b', '2027-01-04', '17:00', '01:00'),
    ])
    expect(got.restMinutes).toBe(6 * 60)
  })

  it('does not blame the swap for what was wrong before it', () => {
    const long = [
      shift('t', 'b', '2027-01-06', '08:00', '22:00'),
      shift('u', 'b', '2027-01-06', '08:00', '09:00'),
    ]
    expect(effect([shift('s', 'a', '2027-01-04'), ...long]).warnings).toEqual([])
  })

  it('keeps the midday ban for an outdoor job in summer', () => {
    const summer = '2027-07-04'
    const got = swapEffect({
      week: summer,
      shift: shift('s', 'a', '2027-07-05', '11:00', '16:00'),
      from: person('a'),
      to: person('b', { outdoor: true }),
      shifts: [shift('s', 'a', '2027-07-05', '11:00', '16:00')],
      context: { ...context, rules: labourRules(summer) },
    })
    expect(got.warnings.map((w) => w.code)).toEqual(['midday_ban'])
    expect(got.costChangeFils).toBeNull()
    expect(got.needsAccept).toBe(true)
  })
})
