import { addDays } from '@mubinflow/core'
import { labourRules } from '@mubinflow/uae-rules'
import { describe, expect, it } from 'vitest'
import { clockedIssues } from './hours.ts'
import { type RotaPerson, type RotaShift, rotaWarnings } from './rota.ts'

const rules = labourRules('2027-01-04')
const base = { rules, normalMinutes: 480, threeWeekMinutes: 480, age: 30, restDayOrHoliday: false }
const day = (...segments: [number, number][]) => ({
  segments,
  workedMinutes: segments.reduce((sum, [a, b]) => sum + b - a, 0),
  // The first break only, which is all these days have that matters.
  breakMinutes: segments.length > 1 ? (segments[1]?.[0] ?? 0) - (segments[0]?.[1] ?? 0) : 0,
})
const at = (h: number) => h * 60

describe('the hours as they were clocked', () => {
  it('accepts a full day with an hour off in the middle', () => {
    expect(clockedIssues(day([at(9), at(13)], [at(14), at(18)]), base)).toEqual([])
  })

  it('sees a missing or short break', () => {
    expect(clockedIssues(day([at(9), at(15)]), base)).toEqual(['break_missed'])
    expect(clockedIssues(day([at(9), at(13)], [at(13.5), at(16)]), base)).toEqual(['break_missed'])
  })

  it('sees more than two hours of overtime, and more than 144 hours in three weeks', () => {
    const long = day([at(8), at(13)], [at(14), at(19)], [at(20), at(21)])
    expect(clockedIssues(long, { ...base, threeWeekMinutes: at(145) })).toEqual([
      'overtime_limit',
      'over_3_weeks',
    ])
  })

  it('holds somebody under 18 to six hours, by day, with no overtime or rest day', () => {
    const young = { ...base, age: 16, restDayOrHoliday: true, normalMinutes: 360 }
    expect(clockedIssues(day([at(13), at(17)], [at(18), at(21)]), young)).toEqual([
      'juvenile_hours',
      'juvenile_night',
      'juvenile_overtime',
      'juvenile_day',
    ])
  })
})

describe('the week as it is planned', () => {
  const person = (more: Partial<RotaPerson> = {}): RotaPerson => ({
    id: 'a',
    startDate: '2025-01-01',
    endDate: null,
    dailyHours: 8,
    birthDate: '1990-01-01',
    outdoor: false,
    job: 'waiter',
    healthCardExpiresOn: null,
    restDay: 0,
    ...more,
  })
  const week = '2027-01-18'
  const shift = (date: string, from = '09:00', to = '18:00', job = 'waiter'): RotaShift => ({
    id: date + from,
    staffId: 'a',
    day: date,
    from,
    to,
    breakMinutes: 60,
    job,
  })
  const context = { rules, isRamadan: () => false, onLeave: () => false, alcoholBranch: true }
  const codes = (p: RotaPerson, shifts: RotaShift[], more: object = {}) =>
    rotaWarnings(week, [p], shifts, { ...context, ...more }).map((w) => w.code)

  it('counts three weeks together', () => {
    // 9 hours a day, six days a week: 54 hours a week, 162 in three.
    const shifts = [-14, -7, 0].flatMap((w) =>
      [0, 1, 2, 3, 4, 5].map((i) => shift(addDays(week, w + i), '08:00', '18:00')),
    )
    expect(codes(person({ dailyHours: 9 }), shifts)).toContain('over_3_weeks')
    expect(
      codes(
        person(),
        shifts.filter((s) => s.day >= week),
      ),
    ).not.toContain('over_3_weeks')
  })

  it('warns past two hours of overtime in a day', () => {
    expect(codes(person(), [shift(week, '08:00', '19:00')])).not.toContain('overtime_limit')
    expect(codes(person(), [shift(week, '08:00', '20:00')])).toContain('overtime_limit')
  })

  it('keeps somebody under 18 off the rest day and holidays', () => {
    const young = person({ birthDate: '2010-06-01' })
    const short = [shift('2027-01-24', '09:00', '14:00'), shift(week, '09:00', '14:00')]
    expect(codes(young, short)).toEqual(['juvenile_day'])
    expect(codes(young, short.slice(1), { holidays: new Set([week]) })).toEqual(['juvenile_day'])
  })

  it('keeps somebody under 21 off every drink job in Abu Dhabi, and only the bar elsewhere', () => {
    const p = person({ birthDate: '2008-01-01' })
    expect(codes(p, [shift(week)], { abuDhabi: true })).toContain('alcohol_age')
    expect(codes(p, [shift(week)])).not.toContain('alcohol_age')
    expect(codes(p, [shift(week, '09:00', '18:00', 'cook')], { abuDhabi: true })).not.toContain('alcohol_age')
  })
})
