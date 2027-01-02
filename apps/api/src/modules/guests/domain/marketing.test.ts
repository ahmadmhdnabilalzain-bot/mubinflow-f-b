import { describe, expect, it } from 'vitest'
import { cleanRow, parseBirthday } from './import.ts'
import { alcoholWords, inSendingHours, messageBody, nextSendingTime, withinOuterHours } from './marketing.ts'

describe('marketing law', () => {
  it.each([
    'Free beer on Friday',
    'Happy hour from 5!',
    'عرض على النبيذ الليلة',
    'استمتع بالكوكتيلات والمشروبات الكحولية',
    'Two Mojito for one',
  ])('refuses alcohol advertising: %s', (message) => {
    expect(alcoholWords(message, ['Mojito'])).not.toEqual([])
  })

  it.each(['Come for our new ginger cake', 'خصم على القهوة هذا الأسبوع', 'Drumsticks and rumali roti'])(
    'allows %s',
    (message) => {
      expect(alcoholWords(message)).toEqual([])
    },
  )

  it('sends only in the allowed hours, Dubai time', () => {
    const hours = { from: '09:00', to: '18:00' }
    expect(inSendingHours(new Date('2027-03-01T05:00:00Z'), hours)).toBe(true)
    expect(inSendingHours(new Date('2027-03-01T14:00:00Z'), hours)).toBe(false)
    expect(nextSendingTime(new Date('2027-03-01T03:00:00Z'), hours).toISOString()).toBe(
      '2027-03-01T05:00:00.000Z',
    )
    expect(nextSendingTime(new Date('2027-03-01T20:30:00Z'), hours).toISOString()).toBe(
      '2027-03-02T05:00:00.000Z',
    )
    expect(withinOuterHours('07:00', '21:00')).toBe(true)
    expect(withinOuterHours('09:00', '22:00')).toBe(false)
  })

  it('adds the sender and the way to stop', () => {
    expect(messageBody('Hello ', 'en', 'Palm', 'https://x/u/1')).toBe(
      'Hello\nPalm\nStop these messages: https://x/u/1',
    )
  })
})

describe('imported rows', () => {
  it('reads dates as written here', () => {
    expect(parseBirthday('5/3')).toEqual({ month: 3, day: 5, year: null })
    expect(parseBirthday('29/02')).toEqual({ month: 2, day: 29, year: null })
    expect(parseBirthday('1990-12-31')).toEqual({ month: 12, day: 31, year: 1990 })
    expect(parseBirthday('31/02/1990')).toBeNull()
    expect(parseBirthday('soon')).toBeNull()
  })

  it('cleans a row and says what is wrong', () => {
    expect(
      cleanRow({ name: ' Sara ', phone: '050 123 4567', tags: 'family؛, friday', marketing: 'نعم' }),
    ).toMatchObject({
      problem: null,
      row: { name: 'Sara', phone: '+971501234567', marketing: true, language: 'en' },
    })
    expect(cleanRow({ name: 'Sara', phone: '12' }).problem).toBe('bad_phone')
    expect(cleanRow({ name: '' }).problem).toBe('no_name')
  })
})
