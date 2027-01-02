import { expect, it } from 'vitest'
import { isoMoment } from './timestamp.ts'

it.each([
  '2027-01-01 10:00:00+00',
  '2027-01-01 10:00:00.5+00',
  '2027-01-01 10:00:00.12+00',
  '2027-01-01 10:00:00.123+00',
  '2027-01-01 10:00:00.1235+00',
  '2027-12-31 23:59:59.999999+00',
  '2027-01-01 00:00:00.000001+00',
  // A database that keeps another time: a venue PC set to Dubai.
  '2027-01-01 14:00:00+04',
  '2027-01-01 01:30:00.25+04',
  '2027-01-01 15:30:00.25+05:30',
  '2026-12-31 20:00:00-03',
])('reads %s as a date would', (text) => {
  expect(isoMoment(text)).toBe(new Date(text).toISOString())
})
