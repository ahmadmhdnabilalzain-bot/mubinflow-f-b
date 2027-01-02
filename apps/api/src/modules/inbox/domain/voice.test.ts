import { describe, expect, it } from 'vitest'
import { spokenDay, spokenLanguage, spokenParty, spokenTime, spokenYes, wantsPerson } from './voice.ts'

// 2027-01-01 is a Friday.
const TODAY = '2027-01-01'
const OFFERED = ['12:00', '13:30', '19:00', '20:00', '20:30']

describe('what a caller said', () => {
  it('reads a day only when one day was named', () => {
    expect(spokenDay('Today please.', TODAY)).toBe(TODAY)
    expect(spokenDay('بكرة', TODAY)).toBe('2027-01-02')
    expect(spokenDay('بعد بكرة', TODAY)).toBe('2027-01-03')
    expect(spokenDay('next Monday', TODAY)).toBe('2027-01-04')
    expect(spokenDay('الجمعة', TODAY)).toBe(TODAY)
    expect(spokenDay('today or tomorrow', TODAY)).toBeNull()
    expect(spokenDay('soon', TODAY)).toBeNull()
  })

  it('reads one number, never choosing between two', () => {
    expect(spokenParty('We are four people', null)).toBe(4)
    expect(spokenParty('ستة', null)).toBe(6)
    expect(spokenParty('', '3')).toBe(3)
    expect(spokenParty('two or three', null)).toBeNull()
    expect(spokenParty('a few of us', null)).toBeNull()
  })

  it('takes only a free time, and not one that could be morning or evening', () => {
    expect(spokenTime('8 p.m.', OFFERED)).toBe('20:00')
    expect(spokenTime('eight', OFFERED)).toBe('20:00')
    expect(spokenTime('half past eight', OFFERED)).toBe('20:30')
    expect(spokenTime('الساعة ثمانية ونصف', OFFERED)).toBe('20:30')
    expect(spokenTime('13:30', OFFERED)).toBe('13:30')
    expect(spokenTime('12', [...OFFERED, '00:00'])).toBeNull()
    expect(spokenTime('quarter past eight', OFFERED)).toBeNull()
    expect(spokenTime('nine', OFFERED)).toBeNull()
  })

  it('reads yes, no, the language and a wish for a person', () => {
    expect(spokenYes('Yes, please.', null)).toBe(true)
    expect(spokenYes('لا', null)).toBe(false)
    expect(spokenYes('maybe', null)).toBeNull()
    expect(spokenLanguage('', '1')).toBe('ar')
    expect(spokenLanguage('English', null)).toBe('en')
    expect(wantsPerson('can I talk to someone', null)).toBe(true)
    expect(wantsPerson('', '0')).toBe(true)
    expect(wantsPerson('أريد موظف', null)).toBe(true)
  })
})
