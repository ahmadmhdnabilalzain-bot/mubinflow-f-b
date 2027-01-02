import { describe, expect, it } from 'vitest'
import { draftText, heldBack, quietestDay, readGoal, suggestedTime, weekdayAverages } from './assistant.ts'

describe('what one sentence asks for', () => {
  it.each([
    ['Quiet Mondays', 'quiet_day', 1],
    ['my tuesdays are slow', 'quiet_day', 2],
    ['يوم الاثنين هادئ', 'quiet_day', 1],
    ['New iftar menu', 'new_dish', null],
    ['عندنا قائمة إفطار جديدة', 'new_dish', null],
    ['bring back the people who stopped coming', 'bring_back', null],
    ['something for birthdays', 'birthdays', null],
    ['thank our regulars', 'thank_regulars', null],
    ['fill lunch', 'lunch', null],
    ['Wednesdays', 'quiet_day', 3],
    ['more guests please', 'general', null],
  ])('reads "%s"', (sentence, kind, weekday) => {
    expect(readGoal(sentence)).toEqual({ kind, weekday })
  })

  it('finds the weakest weekday from the days that traded', () => {
    const averages = weekdayAverages(
      new Map([
        ['2027-01-04', 1_000],
        ['2027-01-11', 3_000],
        ['2027-01-05', 9_000],
        ['2027-01-06', 0],
      ]),
    )
    expect(averages[1]).toBe(2_000)
    expect(averages[2]).toBe(9_000)
    expect(averages[3]).toBeNull()
    expect(quietestDay(averages)).toBe(1)
    expect(quietestDay(weekdayAverages(new Map()))).toBeNull()
  })

  it('suggests the day before, late in the morning and inside the sending hours', () => {
    // 2027-01-02 is a Saturday.
    const hours = { from: '09:00', to: '18:00' }
    expect(suggestedTime('2027-01-02', 1, hours)).toBe('2027-01-03T11:00:00+04:00')
    expect(suggestedTime('2027-01-02', 0, hours)).toBe('2027-01-09T11:00:00+04:00')
    expect(suggestedTime('2027-01-02', null, { from: '14:00', to: '18:00' })).toBe(
      '2027-01-03T14:00:00+04:00',
    )
    expect(draftText({ kind: 'quiet_day', weekday: 1 }, 'en')).toContain('Monday')
    expect(draftText({ kind: 'quiet_day', weekday: 1 }, 'ar')).toContain('الاثنين')
  })

  it('holds back the same share every time, and nobody from a short list', () => {
    const ids = Array.from({ length: 40 }, (_, i) => `g${i}`)
    const order = (id: string) => [...id].reverse().join('')
    expect(heldBack(ids, 10, order).size).toBe(4)
    expect(heldBack(ids, 10, order)).toEqual(heldBack([...ids].reverse(), 10, order))
    expect(heldBack(ids.slice(0, 19), 10, order).size).toBe(0)
    expect(heldBack(ids, 0, order).size).toBe(0)
  })
})
