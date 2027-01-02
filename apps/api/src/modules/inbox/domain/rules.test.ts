import { asNumberedTemplate, fillMessage } from '@mubinflow/core'
import { describe, expect, it } from 'vitest'
import { nextCallStatus } from '../application/calls.ts'
import { PHONE_LINES } from '../infrastructure/phone-lines.ts'
import { metaBody } from '../infrastructure/providers.ts'
import { readHook } from '../infrastructure/whatsapp.ts'
import { asksToBook, asksToStop, readDay, readParty, readTime } from './chat.ts'
import { templateValue, whenFor } from './texts.ts'
import { hasMissedCall, isDone, isSnoozed } from './thread.ts'
import { freeUntil, nextDeliveryState } from './window.ts'

const typed = (text: string) => ({ text, button: null })
const now = new Date('2027-01-01T08:00:00Z')

describe('what a guest types in the booking chat', () => {
  it('starts only on a clear wish to book', () => {
    expect(asksToBook('Can I book a table?')).toBe(true)
    expect(asksToBook('أريد حجز طاولة')).toBe(true)
    expect(asksToBook('Is the facebook page yours?')).toBe(false)
    expect(asksToStop(' STOP. ')).toBe(true)
    expect(asksToStop("Don't stop the music")).toBe(false)
  })

  it('reads days, guests and times in both scripts, and nothing it is not sure of', () => {
    expect(readDay(typed('غدا'), '2027-12-31')).toBe('2028-01-01')
    expect(readDay(typed('14/3'), '2027-01-01')).toBe('2027-03-14')
    expect(readDay(typed('1/1'), '2027-06-01')).toBe('2028-01-01')
    expect(readDay(typed('31/2'), '2027-01-01')).toBeNull()
    expect(readDay(typed('next week sometime'), '2027-01-01')).toBeNull()
    expect(readParty(typed('٤ أشخاص'))).toBe(4)
    expect(readParty(typed('four or five'))).toBeNull()
    const offered = ['13:00', '20:00', '20:30']
    expect(readTime(typed('8'), offered)).toBe('20:00')
    expect(readTime(typed('8:30 pm'), offered)).toBe('20:30')
    expect(readTime(typed('١:٠٠ م'), offered)).toBe('13:00')
    expect(readTime(typed('21:00'), offered)).toBeNull()
  })
})

describe('texts', () => {
  it('fills the places and leaves no empty lines behind', () => {
    expect(fillMessage('Hi {name},\n{link}\n\n\n{venue} ', { name: 'Noor', link: '', venue: 'Palm' })).toBe(
      'Hi Noor,\n\nPalm',
    )
    expect(asNumberedTemplate('{name} at {time}, {name}')).toEqual({
      body: '{{1}} at {{2}}, {{1}}',
      places: ['name', 'time'],
    })
    // Meta refuses line breaks in values.
    expect(templateValue('two\nlines    apart')).toBe('two lines apart')
  })

  it('says days and times as they are in the UAE', () => {
    expect(whenFor('2027-01-01T22:30:00Z', 'en')).toEqual({ date: 'Saturday 2 January', time: '02:30' })
    expect(whenFor('2027-01-01T08:00:00Z', 'ar').date).toContain('يناير')
  })
})

describe('the 24-hour window and delivery states', () => {
  it('closes exactly a day after the guest last wrote', () => {
    expect(freeUntil('2026-12-31T08:00:01Z', now)).not.toBeNull()
    expect(freeUntil('2026-12-31T08:00:00Z', now)).toBeNull()
    expect(freeUntil(null, now)).toBeNull()
  })

  it('never moves a message backwards', () => {
    expect(nextDeliveryState('sent', 'read')).toBe('read')
    expect(nextDeliveryState('read', 'delivered')).toBeNull()
    expect(nextDeliveryState('delivered', 'failed')).toBeNull()
    expect(nextDeliveryState('queued', 'delivered')).toBeNull()
    expect(nextCallStatus('ringing', 'ended')).toBe('missed')
    expect(nextCallStatus('answered', 'ringing')).toBe('answered')
    expect(nextCallStatus('missed', 'answered')).toBe('missed')
  })
})

describe('what a conversation needs', () => {
  const base = {
    lastIncomingAt: '2027-01-01T07:00:00Z',
    lastOutgoingAt: null,
    doneAt: null,
    snoozedUntil: null,
    snoozedAt: null,
  }

  it('is done or put off until the guest writes again', () => {
    const done = { ...base, doneAt: '2027-01-01T07:30:00Z' }
    expect(isDone(done)).toBe(true)
    expect(isDone({ ...done, lastIncomingAt: '2027-01-01T07:31:00Z' })).toBe(false)
    const later = { ...base, snoozedUntil: '2027-01-01T10:00:00Z', snoozedAt: '2027-01-01T07:30:00Z' }
    expect(isSnoozed(later, now)).toBe(true)
    expect(isSnoozed(later, new Date('2027-01-01T10:00:00Z'))).toBe(false)
    expect(isSnoozed({ ...later, lastIncomingAt: '2027-01-01T07:45:00Z' }, now)).toBe(false)
  })

  it('keeps a missed call until it is answered or finished', () => {
    expect(hasMissedCall('2027-01-01T07:00:00Z', base)).toBe(true)
    expect(hasMissedCall('2027-01-01T07:00:00Z', { ...base, lastOutgoingAt: '2027-01-01T07:05:00Z' })).toBe(
      false,
    )
    expect(hasMissedCall(null, base)).toBe(false)
  })
})

describe('what comes from outside', () => {
  it('ignores what it cannot read, and messages for another number', () => {
    expect(readHook({ nonsense: true }, '1')).toEqual({ messages: [], statuses: [] })
    const value = {
      metadata: { phone_number_id: '2' },
      messages: [{ from: '971501234567', id: 'x', timestamp: '1', type: 'sticker' }],
    }
    expect(readHook({ entry: [{ changes: [{ value }] }] }, '1').messages).toEqual([])
    expect(readHook({ entry: [{ changes: [{ value }] }] }, '2').messages).toMatchObject([
      { from: '+971501234567', kind: 'other', text: '' },
    ])
    for (const system of Object.values(PHONE_LINES)) expect(system.read({ junk: 1 }, now)).toEqual([])
    expect(PHONE_LINES['3cx'].read({ number: '0501234567', type: 'Outbound' }, now)).toEqual([])
  })

  it('offers up to three buttons, and a list beyond that', () => {
    const choices = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `${i}`, title: `${i}` }))
    expect(metaBody({ to: '+9715', text: 'x', choices: choices(3) })).toMatchObject({
      interactive: { type: 'button' },
    })
    expect(metaBody({ to: '+9715', text: 'x', choices: choices(12) })).toMatchObject({
      interactive: { type: 'list', action: { sections: [{ rows: choices(10) }] } },
    })
  })
})
