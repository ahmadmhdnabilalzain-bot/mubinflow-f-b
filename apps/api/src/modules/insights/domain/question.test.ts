import { describe, expect, it } from 'vitest'
import { localReader } from './question.ts'

// Friday 1 January 2027.
const known = {
  today: '2027-01-01',
  branches: [
    { id: 'marina', name: 'Marina', nameAr: 'المرسى' },
    { id: 'deira', name: 'Deira', nameAr: 'ديرة' },
  ],
  dishes: [
    { id: 'wings', name: 'Chicken Wings', nameAr: 'أجنحة دجاج' },
    { id: 'burger', name: 'Palm Burger', nameAr: 'برجر بالم' },
  ],
}
const read = (q: string) => localReader.read(q, known)

describe('asking in words', () => {
  it('finds the report and the days, in both languages', async () => {
    expect(await read('What were our sales yesterday?')).toMatchObject({
      report: 'days',
      from: '2026-12-31',
      to: '2026-12-31',
    })
    expect(await read('كم كانت المبيعات أمس؟')).toMatchObject({ report: 'days', from: '2026-12-31' })
    expect(await read('VAT last month')).toMatchObject({
      report: 'tax',
      from: '2026-12-01',
      to: '2026-12-31',
    })
    expect(await read('الخصومات آخر ١٤ يوما')).toMatchObject({ report: 'discounts', from: '2026-12-19' })
    expect(await read('busiest hour this week')).toMatchObject({ report: 'hours', from: '2026-12-28' })
    expect(await read('profit in December')).toMatchObject({
      report: 'profit_dishes',
      from: '2026-12-01',
      to: '2026-12-31',
    })
  })

  it('finds the branch and the dish by name', async () => {
    expect(await read('How many Chicken Wings did we sell at Deira last week?')).toMatchObject({
      report: 'items',
      dishId: 'wings',
      branchId: 'deira',
      from: '2026-12-21',
      to: '2026-12-27',
    })
    expect(await read('مبيعات برجر بالم في المرسى')).toMatchObject({ dishId: 'burger', branchId: 'marina' })
  })

  it('says when no period was named', async () => {
    expect(await read('who sold the most?')).toMatchObject({ assumedPeriod: true, from: '2026-12-26' })
  })

  it('does not know, rather than guessing', async () => {
    for (const question of [
      'Is the fridge broken?',
      'كيف حال الطقس',
      'What will sales be tomorrow?',
      'vegetables',
    ]) {
      expect((await read(question)).report, question).toBeNull()
    }
  })
})
