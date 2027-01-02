import { describe, expect, it } from 'vitest'
import { wallState } from './wall.ts'

const base = { notNeeded: false, expiresOn: '2027-06-01', currentRecordId: 'r1', today: '2027-02-01' }
const seen = (day: string, seen: 'ok' | 'missing' = 'ok', recordId: string | null = 'r1') => ({
  seen,
  day,
  recordId,
})

describe('the state of a thing on the wall', () => {
  it('asks for a look until there is one, and again after thirty days', () => {
    expect(wallState({ ...base, last: null })).toBe('never')
    expect(wallState({ ...base, last: seen('2027-01-03') })).toBe('ok')
    expect(wallState({ ...base, last: seen('2027-01-02') })).toBe('long_ago')
  })

  it('says a problem stays until a later look finds it right', () => {
    expect(wallState({ ...base, last: seen('2027-01-31', 'missing') })).toBe('problem')
  })

  it('asks again once the paper is renewed or has run out', () => {
    expect(wallState({ ...base, currentRecordId: 'r2', last: seen('2027-01-31') })).toBe('renewed')
    expect(wallState({ ...base, expiresOn: '2027-01-31', last: seen('2027-01-31') })).toBe('expired')
    // On the last day it is still good.
    expect(wallState({ ...base, expiresOn: '2027-02-01', last: seen('2027-01-31') })).toBe('ok')
  })

  it('leaves out what is not needed', () => {
    expect(wallState({ ...base, notNeeded: true, last: null })).toBe('off')
  })
})
