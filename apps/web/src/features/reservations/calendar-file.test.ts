import { describe, expect, it } from 'vitest'
import { calendarFile } from './calendar-file.ts'

describe('the calendar file of a booking', () => {
  const entry = {
    uid: 'abc@mubinflow',
    title: 'Table at Marina; Grill, Bar',
    start: '2027-01-03T16:00:00.000Z',
    durationMinutes: 105,
    location: 'Jumeirah 1,\nDubai',
    url: 'https://example.com/book/manage/x',
  }
  const file = calendarFile(entry, Date.parse('2027-01-01T08:00:00Z'))

  it('says when in UTC, and writes out what has a meaning', () => {
    expect(file).toContain('DTSTART:20270103T160000Z\r\n')
    expect(file).toContain('DTEND:20270103T174500Z\r\n')
    expect(file).toContain('SUMMARY:Table at Marina\\; Grill\\, Bar')
    expect(file).toContain('LOCATION:Jumeirah 1\\,\\nDubai')
    expect(file.endsWith('END:VCALENDAR\r\n')).toBe(true)
  })

  it('folds long lines, counting Arabic letters as the bytes they are', () => {
    const long = calendarFile({ ...entry, title: 'طاولة '.repeat(30) }, 0)
    const lines = long.split('\r\n')
    expect(lines.every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true)
    expect(long.replaceAll('\r\n ', '')).toContain('طاولة '.repeat(30))
  })
})
