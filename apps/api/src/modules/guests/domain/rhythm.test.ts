import { addDays } from '@mubinflow/core'
import { describe, expect, it } from 'vitest'
import { openDays, rhythmOf, silenceOf, suggestFor, yearlyPauses } from './rhythm.ts'

const rules = { minVisits: 4, maxUsualGapDays: 60, factorPercent: 200, minExtraDays: 7 }
const every = (gap: number, count: number, from = '2027-04-01') =>
  Array.from({ length: count }, (_, i) => addDays(from, i * gap))

describe('visit rhythm', () => {
  it('finds the usual gap', () => {
    expect(rhythmOf(every(6, 8), rules)).toEqual({ usualDays: 6, limitDays: 13 })
    expect(rhythmOf(every(1, 10), rules)).toEqual({ usualDays: 1, limitDays: 8 })
    expect(rhythmOf(every(30, 5), rules)).toEqual({ usualDays: 30, limitDays: 60 })
  })

  it('is not moved by one odd gap', () => {
    const days = [...every(7, 5), '2027-07-20', '2027-07-27', '2027-08-03']
    expect(rhythmOf(days, rules)).toEqual({ usualDays: 7, limitDays: 14 })
  })

  it('needs enough visits, on different days, to call someone a regular', () => {
    expect(rhythmOf(every(6, 3), rules)).toBeNull()
    expect(rhythmOf(['2027-04-01', '2027-04-01', '2027-04-01', '2027-04-01'], rules)).toBeNull()
    expect(rhythmOf(every(90, 6, '2026-01-01'), rules)).toBeNull()
  })

  it('gives an irregular guest more room', () => {
    const days = ['2027-04-01', '2027-04-04', '2027-04-22', '2027-04-25', '2027-05-15', '2027-05-18']
    expect(rhythmOf(days, rules)).toEqual({ usualDays: 3, limitDays: 18 })
  })

  it('misses someone only when clearly past their own rhythm', () => {
    const days = every(6, 8)
    const last = days.at(-1) ?? ''
    expect(silenceOf(days, addDays(last, 13), rules)).toBeNull()
    expect(silenceOf(days, addDays(last, 19), rules)).toMatchObject({
      usualDays: 6,
      daysSince: 19,
      lastVisit: last,
    })
  })

  it('does not count the summer break as silence', () => {
    const days = every(7, 6, '2027-05-20')
    const summer = yearlyPauses('2027-01-01', '2027-12-31', '07-01', '08-31')
    expect(days.at(-1)).toBe('2027-06-24')
    expect(silenceOf(days, '2027-09-07', rules)).not.toBeNull()
    // 6 days before the break and 7 after it: 13, not past the limit of 14.
    expect(silenceOf(days, '2027-09-07', rules, summer)).toBeNull()
    expect(silenceOf(days, '2027-09-09', rules, summer)).toMatchObject({ daysSince: 77, usualDays: 7 })
  })

  it('does not count Ramadan, also in the gaps of the past', () => {
    const pauses = [{ from: '2027-02-08', to: '2027-03-12' }]
    const days = ['2027-01-14', '2027-01-21', '2027-01-28', '2027-02-04', '2027-03-15', '2027-03-22']
    expect(openDays('2027-02-04', '2027-03-15', pauses)).toBe(6)
    expect(rhythmOf(days, rules, pauses)).toEqual({ usualDays: 7, limitDays: 14 })
  })

  it('counts a pause once where two overlap, across the new year', () => {
    const winter = yearlyPauses('2027-12-01', '2028-01-31', '12-20', '01-05')
    expect(openDays('2027-12-18', '2028-01-08', winter)).toBe(4)
    expect(openDays('2027-12-18', '2028-01-08', [...winter, { from: '2027-12-25', to: '2028-01-06' }])).toBe(
      3,
    )
  })

  it('suggests what fits the guest and what they agreed to', () => {
    const guest = { unhappy: false, vip: false, bigSpender: false, mayCall: true, mayMessage: true }
    expect(suggestFor({ ...guest, unhappy: true })).toBe('apologise')
    expect(suggestFor({ ...guest, vip: true })).toBe('call')
    expect(suggestFor(guest)).toBe('message')
    expect(suggestFor({ ...guest, mayCall: false, mayMessage: false, vip: true })).toBe('greet')
  })
})
