import { describe, expect, it } from 'vitest'
import { withBookingNotes } from './booking-notes.ts'

describe('what a booking adds to an order', () => {
  const order = { allergies: ['milk'], note: 'Window seat' }

  it('adds the allergies and the note and keeps what was there', () => {
    expect(withBookingNotes(order, { allergies: ['tree_nuts', 'milk'], notes: 'Peanuts, by phone' })).toEqual(
      {
        allergies: ['milk', 'tree_nuts'],
        note: 'Window seat\nPeanuts, by phone',
      },
    )
  })

  it('takes nothing away when the booking says nothing', () => {
    expect(withBookingNotes(order, { allergies: [], notes: null })).toEqual(order)
    expect(withBookingNotes(order, {})).toEqual(order)
  })

  it('writes the same note once', () => {
    const once = withBookingNotes({ allergies: [], note: null }, { notes: 'No sesame' })
    expect(withBookingNotes(once, { notes: 'No sesame' })).toEqual(once)
  })

  it('says what is being celebrated, once', () => {
    const once = withBookingNotes(
      { allergies: [], note: null },
      { occasion: 'birthday', notes: 'Bring a candle' },
    )
    expect(once.note).toBe('Birthday · عيد ميلاد\nBring a candle')
    expect(withBookingNotes(once, { occasion: 'birthday', notes: 'Bring a candle' })).toEqual(once)
    expect(withBookingNotes(order, { occasion: 'other' })).toEqual(order)
  })
})
