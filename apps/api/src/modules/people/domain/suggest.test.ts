import { labourRules } from '@mubinflow/uae-rules'
import { describe, expect, it } from 'vitest'
import { rotaWarnings } from './rota.ts'
import { type Candidate, type SuggestInput, suggestShifts } from './suggest.ts'

/** 2027-01-04 is a Monday. */
const WEEK = '2027-01-04'
const DAYS = [0, 1, 2, 3, 4, 5, 6].map((i) => `2027-01-${String(4 + i).padStart(2, '0')}`)

const waiter = (id: string, more: Partial<Candidate> = {}): Candidate => ({
  id,
  job: 'waiter',
  startDate: '2025-01-01',
  endDate: null,
  restDay: 0,
  dailyHours: 8,
  weeklyHours: 48,
  birthDate: null,
  outdoor: false,
  healthCardExpiresOn: null,
  ...more,
})

const evening = new Map([
  [18, 20],
  [19, 40],
  [20, 40],
  [21, 30],
  [22, 10],
])

const input = (more: Partial<SuggestInput> = {}): SuggestInput => ({
  week: WEEK,
  days: DAYS.map((date) => ({ date, load: evening })),
  needs: [],
  follow: [{ job: 'waiter', guestsPerPerson: 20 }],
  staff: [waiter('a'), waiter('b'), waiter('c', { restDay: 1 })],
  planned: [],
  rules: labourRules(WEEK),
  isRamadan: () => false,
  onLeave: () => false,
  alcoholBranch: false,
  ...more,
})

const warnings = (i: SuggestInput, shifts: ReturnType<typeof suggestShifts>) =>
  rotaWarnings(
    i.week,
    i.staff.map((s) => ({ ...s })),
    [...i.planned, ...shifts].map((s, n) => ({ ...s, id: String(n) })),
    { rules: i.rules, isRamadan: i.isRamadan, onLeave: i.onLeave, alcoholBranch: i.alcoholBranch },
  )

const onHour = (shifts: ReturnType<typeof suggestShifts>, day: string, hour: number) =>
  shifts.filter(
    (s) => s.day === day && Number(s.from.slice(0, 2)) <= hour && Number(s.to.slice(0, 2) || 24) > hour,
  ).length

describe('a suggested rota', () => {
  it('has enough people at the busiest hour and breaks no rule', () => {
    const i = input()
    const shifts = suggestShifts(i)
    expect(warnings(i, shifts)).toEqual([])
    for (const day of DAYS) expect(onHour(shifts, day, 19)).toBeGreaterThanOrEqual(2)
    // Nobody is brought in for less than four hours.
    for (const s of shifts)
      expect(Number(s.to.slice(0, 2)) - Number(s.from.slice(0, 2))).toBeGreaterThanOrEqual(4)
  })

  it('leaves an open shift rather than plan someone on leave, past their week or with an old health card', () => {
    const i = input({
      days: [{ date: WEEK, load: evening }],
      staff: [
        waiter('a', { healthCardExpiresOn: '2027-01-01' }),
        waiter('b'),
        waiter('c', { weeklyHours: 1 }),
      ],
      onLeave: (id) => id === 'b',
    })
    const shifts = suggestShifts(i)
    expect(shifts.map((s) => s.staffId)).toEqual([null, null])
  })

  it('shortens the day in Ramadan and never plans a seventh day', () => {
    const ramadan = input({ isRamadan: () => true })
    expect(warnings(ramadan, suggestShifts(ramadan))).toEqual([])
    const tireless = input({
      staff: [waiter('a', { restDay: 0 })],
      planned: ['2027-01-01', '2027-01-02', '2027-01-03'].map((day) => ({
        staffId: 'a',
        day,
        from: '18:00',
        to: '23:00',
        breakMinutes: 0,
        job: 'waiter',
      })),
    })
    const shifts = suggestShifts(tireless)
    expect(warnings(tireless, shifts)).toEqual([])
    expect(shifts.filter((s) => s.staffId === null).length).toBeGreaterThan(0)
  })

  it('counts what is already planned, follows the numbers the manager typed and invents no job', () => {
    const i = input({
      days: [{ date: WEEK, load: new Map([[19, 10]]) }],
      needs: [{ weekday: 1, from: 12, to: 16, job: 'host', count: 1 }],
      staff: [waiter('a'), waiter('h', { job: 'host' })],
      follow: [
        { job: 'waiter', guestsPerPerson: 20 },
        { job: 'cook', guestsPerPerson: 20 },
      ],
      planned: [{ staffId: 'a', day: WEEK, from: '18:00', to: '23:00', breakMinutes: 0, job: 'waiter' }],
    })
    expect(suggestShifts(i)).toEqual([
      { staffId: 'h', day: WEEK, from: '12:00', to: '16:00', breakMinutes: 0, job: 'host' },
    ])
  })
})
