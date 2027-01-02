import { describe, expect, it } from 'vitest'
import { sunsetAt } from './sun.ts'
import { localTime } from './time.ts'

const DUBAI = { lat: 25.2048, lng: 55.2708 }
const at = (date: string, place = DUBAI) => {
  const set = sunsetAt(date, place)
  return set ? localTime(set) : null
}
const minutes = (time: string | null) => {
  const [h = 0, m = 0] = (time ?? '').split(':').map(Number)
  return h * 60 + m
}
const near = (got: string | null, expected: string) =>
  expect(Math.abs(minutes(got) - minutes(expected)), `${got} against ${expected}`).toBeLessThanOrEqual(2)

describe('sunset at a place', () => {
  it('agrees with the published Maghrib of Dubai within two minutes', () => {
    // First day of Ramadan 2027 by estimate: TrueCalendar 18:07, Halal Trip 18:08.
    near(at('2027-02-08'), '18:07')
    near(at('2027-06-21'), '19:12')
    near(at('2027-12-21'), '17:34')
  })

  it('is later further west and earlier further east', () => {
    const abuDhabi = { lat: 24.4539, lng: 54.3773 }
    const fujairah = { lat: 25.1288, lng: 56.3265 }
    expect(minutes(at('2027-02-08', abuDhabi))).toBeGreaterThan(minutes(at('2027-02-08')))
    expect(minutes(at('2027-02-08', fujairah))).toBeLessThan(minutes(at('2027-02-08')))
  })

  it('says nothing where the sun does not set', () => {
    expect(sunsetAt('2027-06-21', { lat: 80, lng: 0 })).toBeNull()
  })
})
