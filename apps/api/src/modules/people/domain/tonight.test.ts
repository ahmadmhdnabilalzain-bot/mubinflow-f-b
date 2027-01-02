import { expect, it } from 'vitest'
import { type AtWork, wagesTonight } from './tonight.ts'

const rules = { dayDivisor: 30, overtimeRateBp: 12_500 }
const person = (more: Partial<AtWork> = {}): AtWork => ({
  job: 'waiter',
  wageFils: 360_000,
  basicFils: 240_000,
  dailyMinutes: 480,
  workedMinutes: 360,
  working: true,
  ...more,
})
const at = (hhmm: string) => new Date(`2027-01-01T${hhmm}:00Z`)

it('counts the part of the day worked, and extra time on the basic wage beyond it', () => {
  expect(wagesTonight([person()], at('12:00'), null, rules)).toMatchObject({
    soFarFils: 9_000,
    dayFils: 12_000,
    sendHome: null,
  })
  // An hour over: 2,400 basic over 30 days of 8 hours is 10 an hour, and a quarter more.
  expect(wagesTonight([person({ workedMinutes: 540 })], at('12:00'), null, rules).soFarFils).toBe(13_250)
})

it('says who could go home when the normal day ends, and what that saves', () => {
  const people = [person(), person({ job: 'runner', workedMinutes: 60 }), person({ working: false })]
  // The waiter is done at 14:00; staying to 18:00 is four hours of extra time.
  expect(wagesTonight(people, at('12:00'), at('18:00'), rules).sendHome).toEqual({
    job: 'waiter',
    at: at('14:00'),
    savesFils: 5_000,
  })
  expect(wagesTonight(people, at('12:00'), at('14:00'), rules).sendHome).toBeNull()
})
