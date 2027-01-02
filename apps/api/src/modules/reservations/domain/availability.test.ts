import { BookingRules } from '@mubinflow/contracts'
import { describe, expect, it } from 'vitest'
import {
  amountsDue,
  chooseTables,
  dueReminders,
  instant,
  paceAllows,
  slotsOn,
  stayMinutes,
  type TableSpec,
  tablesWith,
  waitMinutes,
} from './availability.ts'
import { nextStatus } from './status.ts'

const table = (id: string, seats: number, extra: Partial<TableSpec> = {}): TableSpec => ({
  id,
  seats,
  minSeats: 1,
  combinesWith: [],
  outdoor: false,
  smoking: false,
  ...extra,
})
const H = 3_600_000

describe('times of a day', () => {
  const rules = BookingRules.parse({
    periods: [{ name: 'Dinner', from: '23:00', to: '00:30' }],
    closedDates: ['2027-01-02'],
    specialDays: [
      {
        name: 'Ramadan',
        from: '2027-02-08',
        to: '2027-03-09',
        periods: [{ name: 'Iftar', from: '18:15', to: '18:15', stayMinutes: 120 }],
      },
    ],
  })

  it('runs past midnight and keeps the night on its own date', () => {
    const slots = slotsOn(rules, '2027-01-01')
    expect(slots.map((s) => s.time)).toEqual(['23:00', '23:30', '00:00', '00:30'])
    expect(new Date(slots.at(-1)?.at ?? 0).toISOString()).toBe('2027-01-01T20:30:00.000Z')
  })

  it('has no times on a closed day and one sitting at iftar', () => {
    expect(slotsOn(rules, '2027-01-02')).toEqual([])
    const iftar = slotsOn(rules, '2027-02-10')
    expect(iftar.map((s) => s.time)).toEqual(['18:15'])
    expect(stayMinutes(rules, 2, iftar[0]?.period)).toBe(120)
    expect(stayMinutes(rules, 2)).toBe(90)
    expect(stayMinutes(rules, 40)).toBe(150)
  })
})

describe('choosing tables', () => {
  const tables = [
    table('two', 2),
    table('four', 4, { combinesWith: ['other'] }),
    table('other', 4, { combinesWith: ['four'] }),
    table('patio', 6, { outdoor: true, smoking: true }),
  ]
  const at = instant('2027-01-01', 20 * 60)

  it('takes the smallest that fits, then joins tables, and respects wishes', () => {
    expect(chooseTables(tables, [], at, at + H, 2)).toEqual(['two'])
    expect(chooseTables(tables, [], at, at + H, 7)?.sort()).toEqual(['four', 'other'])
    expect(chooseTables(tables, [], at, at + H, 5)?.sort()).toEqual(['four', 'other'])
    expect(chooseTables(tables, [], at, at + H, 5, { seating: 'outdoor', smoking: false })).toEqual(['patio'])
    expect(chooseTables(tables, [], at, at + H, 2, { seating: 'any', smoking: true })).toEqual(['patio'])
    expect(chooseTables(tables, [], at, at + H, 9)).toBeNull()
  })

  it('treats a table as free again the minute the party before leaves', () => {
    const busy = [{ tableIds: ['two'], start: at - H, end: at }]
    expect(chooseTables(tables, busy, at, at + H, 2)).toEqual(['two'])
    expect(chooseTables(tables, busy, at - 1, at + H, 2)).toEqual(['four'])
  })
})

describe('pace, money, reminders and waiting', () => {
  it('counts arrivals of the same quarter hour only', () => {
    const at = instant('2027-01-01', 20 * 60)
    const arrivals = [{ at: at + 5 * 60_000, party: 6 }]
    expect(paceAllows(10, arrivals, at, 4)).toBe(true)
    expect(paceAllows(10, arrivals, at, 5)).toBe(false)
    expect(paceAllows(10, arrivals, at + 15 * 60_000, 10)).toBe(true)
    expect(paceAllows(null, arrivals, at, 500)).toBe(true)
  })

  it('charges by the rule for the largest party size that applies', () => {
    const rules = [
      { minParty: 6, depositPerGuestFils: 5000, noShowFeePerGuestFils: 10000, lateCancelHours: 24 },
      { minParty: 10, depositPerGuestFils: 10000, noShowFeePerGuestFils: 10000, lateCancelHours: 48 },
    ]
    expect(amountsDue(rules, 4)).toEqual({ depositFils: 0, noShowFeeFils: 0 })
    expect(amountsDue(rules, 6)).toEqual({ depositFils: 30_000, noShowFeeFils: 60_000 })
    expect(amountsDue(rules, 12).depositFils).toBe(120_000)
  })

  it('never sends a reminder whose time has gone', () => {
    const now = instant('2027-01-01', 12 * 60)
    const arrival = now + 5 * H
    expect(dueReminders([24, 3], arrival, now, now)).toEqual([])
    expect(dueReminders([24, 3], arrival, now, now + 2 * H)).toEqual([3])
    expect(dueReminders([24, 3], arrival, now - 48 * H, now)).toEqual([24])
  })

  it('quotes a wait that counts the people already waiting', () => {
    const now = instant('2027-01-01', 20 * 60)
    const tables = [table('a', 4)]
    const busy = [{ tableIds: ['a'], start: now - H, end: now + H / 2 }]
    const base = { tables, busy, now, party: 2, stay: 60 }
    expect(waitMinutes({ ...base, ahead: [] })).toBe(30)
    expect(waitMinutes({ ...base, ahead: [{ party: 2, stay: 60 }] })).toBe(90)
    expect(waitMinutes({ ...base, party: 9, ahead: [] })).toBeNull()
  })

  it('only allows steps that make sense', () => {
    expect(nextStatus('booked', 'arrive')).toBe('arrived')
    expect(nextStatus('seated', 'cancel')).toBeNull()
    expect(nextStatus('left', 'seat')).toBeNull()
    expect(nextStatus('no_show', 'restore')).toBe('booked')
  })
})

describe('picking a table', () => {
  const table = (id: string, seats: number, combinesWith: string[] = []) => ({
    id,
    seats,
    minSeats: 1,
    combinesWith,
    outdoor: false,
    smoking: false,
  })
  const free = [table('a', 2, ['b']), table('b', 2, ['a', 'c']), table('c', 4, ['b']), table('d', 2)]

  it('takes the table alone, or with the fewest that push against it', () => {
    expect(tablesWith(free, 'c', 4)).toEqual(['c'])
    expect(tablesWith(free, 'a', 4)).toEqual(['a', 'b'])
    expect(tablesWith(free, 'a', 8)).toEqual(['a', 'b', 'c'])
    expect(tablesWith(free, 'd', 4)).toBeNull()
    expect(tablesWith(free, 'gone', 1)).toBeNull()
  })
})

describe('needs the guest told us', () => {
  const room = [
    table('plain', 4),
    table('ramp', 4, { stepFree: true }),
    table('hush', 4, { quiet: true }),
    table('both', 6, { stepFree: true, quiet: true }),
  ]
  const at = 0
  const pick = (needs: ('step_free' | 'quiet' | 'prayer_room')[], busy: string[] = [], party = 2) =>
    chooseTables(room, busy.length ? [{ tableIds: busy, start: at, end: H }] : [], at, H, party, {
      seating: 'any',
      smoking: false,
      needs,
    })

  it('keeps the table that answers them, and spares the step-free one from everybody else', () => {
    expect(pick([])).toEqual(['plain'])
    expect(pick([], ['plain', 'hush'])).toEqual(['ramp'])
    expect(pick(['step_free'])).toEqual(['ramp'])
    expect(pick(['quiet'])).toEqual(['hush'])
    expect(pick(['step_free', 'quiet'])).toEqual(['both'])
  })

  it('gives up the quiet corner before the ramp, and seats the party in any case', () => {
    expect(pick(['step_free', 'quiet'], ['both'])).toEqual(['ramp'])
    expect(pick(['step_free'], ['ramp', 'both'])).toEqual(['plain'])
  })
})
