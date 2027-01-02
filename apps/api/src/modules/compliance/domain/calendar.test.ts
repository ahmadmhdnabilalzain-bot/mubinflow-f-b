import { describe, expect, it } from 'vitest'
import { itemState, reminderFor, slotAt, slotStatus, slotsOn } from './calendar.ts'
import { judge, missingAnswer } from './judge.ts'

describe('the calendar', () => {
  it('counts the expiry date itself as valid', () => {
    const on = (expiresOn: string) => itemState({ expiresOn }, 30, '2027-01-01').state
    expect([on('2026-12-31'), on('2027-01-01'), on('2027-01-31'), on('2027-02-01')]).toEqual([
      'expired',
      'due_soon',
      'due_soon',
      'valid',
    ])
    expect(itemState(undefined, 30, '2027-01-01').state).toBe('missing')
    expect(itemState({ expiresOn: null }, 30, '2027-01-01').state).toBe('valid')
  })

  it('reminds from 90 days out and gets louder', () => {
    expect(reminderFor(91)).toBeUndefined()
    expect([90, 61, 60, 30, 14, 7, 0].map((d) => reminderFor(d))).toEqual([
      { step: 90, severity: 'info' },
      { step: 90, severity: 'info' },
      { step: 60, severity: 'info' },
      { step: 30, severity: 'warning' },
      { step: 14, severity: 'warning' },
      { step: 7, severity: 'critical' },
      { step: 0, severity: 'critical' },
    ])
    expect(reminderFor(-3)).toEqual({ step: 'expired', severity: 'critical' })
  })

  it('puts a time after midnight on the night it belongs to', () => {
    // 02:00 in Dubai on Saturday belongs to Friday, and is 22:00 UTC on Friday.
    expect(slotAt('2027-01-01', '02:00', 5)).toBe('2027-01-01T22:00:00.000Z')
    expect(slotAt('2027-01-01', '17:00', 5)).toBe('2027-01-01T13:00:00.000Z')
    const plan = { times: ['17:00', '02:00'], days: [5], startsAt: '2027-01-01T14:00:00.000Z', endsAt: null }
    expect(slotsOn(plan, '2027-01-01', 5)).toEqual(['2027-01-01T22:00:00.000Z'])
    expect(slotsOn(plan, '2027-01-02', 5)).toEqual([])
  })

  it('shows a check as missed two hours after its time', () => {
    const due = '2027-01-01T08:00:00.000Z'
    const at = (time: string) => slotStatus(due, new Date(`2027-01-01T${time}:00Z`), 120)
    expect([at('06:30'), at('07:00'), at('10:00'), at('10:01')]).toEqual(['later', 'due', 'due', 'missed'])
  })
})

describe('judging a reading', () => {
  it('passes exactly on the limit and fails beyond it', () => {
    expect(judge({ kind: 'fridge', tempTenthC: 50 }, { maxTenthC: 50 })).toBeNull()
    expect(judge({ kind: 'fridge', tempTenthC: 51 }, { maxTenthC: 50 })).toBe('too_warm')
    expect(judge({ kind: 'reheating', tempTenthC: 750, minutes: 10 }, { minTenthC: 751 })).toBe('too_cold')
    expect(judge({ kind: 'reheating', tempTenthC: 800, minutes: 61 }, { minTenthC: 751 })).toBe('too_slow')
  })

  it('times cooling from the start', () => {
    const mid = { kind: 'cooling' as const, stage: 'mid' as const }
    expect(judge({ ...mid, tempTenthC: 200, sinceStart: 120 }, {})).toBeNull()
    expect(judge({ ...mid, tempTenthC: 180, sinceStart: 121 }, {})).toBe('too_slow')
    expect(judge({ ...mid, tempTenthC: 210, sinceStart: 60 }, {})).toBe('too_warm')
    expect(judge({ kind: 'cooling', stage: 'end', tempTenthC: 50, sinceStart: 360 }, {})).toBeNull()
    expect(
      judge({ kind: 'cooling', stage: 'end', tempTenthC: 50, sinceStart: 300, roomTemperature: true }, {}),
    ).toBe('too_slow')
  })

  it('judges deliveries by how the goods are kept', () => {
    expect(judge({ kind: 'delivery', storage: 'frozen', tempTenthC: -150 }, {})).toBe('too_warm')
    expect(judge({ kind: 'delivery', storage: 'hot', tempTenthC: 550 }, {})).toBe('too_cold')
    expect(missingAnswer({ kind: 'delivery', storage: 'chilled' })).toBe('temperature_needed')
    expect(missingAnswer({ kind: 'delivery', storage: 'ambient' })).toBe('answer_needed')
    expect(missingAnswer({ kind: 'cleaning' })).toBe('answer_needed')
  })
})
