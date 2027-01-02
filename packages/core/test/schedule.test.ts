import { describe, expect, it } from 'vitest'
import { endsAt, isOn } from '../src/index.ts'

/** Friday 1 January 2027 in the UAE. */
const at = (time: string, day = '2027-01-01') => new Date(`${day}T${time}:00+04:00`)

describe('isOn', () => {
  it('is always on without a schedule', () => {
    expect(isOn(null, at('03:00'))).toBe(true)
  })
  it('includes the start and leaves out the end', () => {
    const happyHour = { days: [5], from: '17:00', to: '20:00' }
    expect(isOn(happyHour, at('16:59'))).toBe(false)
    expect(isOn(happyHour, at('17:00'))).toBe(true)
    expect(isOn(happyHour, at('20:00'))).toBe(false)
    expect(isOn(happyHour, at('18:00', '2027-01-02'))).toBe(false)
  })
  it('runs past midnight as part of the evening it started', () => {
    const ladiesNight = { days: [5], from: '21:00', to: '02:00' }
    expect(isOn(ladiesNight, at('01:30', '2027-01-02'))).toBe(true)
    expect(isOn(ladiesNight, at('01:30', '2027-01-01'))).toBe(false)
    expect(isOn(ladiesNight, at('02:00', '2027-01-02'))).toBe(false)
  })
  it('respects first and last dates', () => {
    const ramadan = { startsOn: '2027-02-08', endsOn: '2027-03-09' }
    expect(isOn(ramadan, at('12:00', '2027-02-07'))).toBe(false)
    expect(isOn(ramadan, at('12:00', '2027-03-09'))).toBe(true)
  })
})

describe('endsAt', () => {
  it('is the end of the window that is on now, also past midnight', () => {
    expect(endsAt({ from: '17:00', to: '20:00' }, at('18:00'))).toEqual(at('20:00'))
    expect(endsAt({ from: '21:00', to: '02:00' }, at('23:00'))).toEqual(at('02:00', '2027-01-02'))
    expect(endsAt({ from: '21:00', to: '02:00' }, at('01:00', '2027-01-02'))).toEqual(
      at('02:00', '2027-01-02'),
    )
  })
  it('is nothing when it is off or has no end', () => {
    expect(endsAt({ from: '17:00', to: '20:00' }, at('21:00'))).toBeNull()
    expect(endsAt({ days: [5] }, at('18:00'))).toBeNull()
  })
})
