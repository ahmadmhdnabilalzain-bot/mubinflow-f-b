import { describe, expect, it } from 'vitest'
import { findProcedures } from './help.ts'

const all = [
  { id: '1', title: 'Closing the till', body: 'Count the drawer and write the total.' },
  { id: '2', title: 'A guest has an allergy', body: 'Tell the chef. Write it on the order.' },
  { id: '3', title: 'إغلاق المطبخ', body: 'أطفئ الفرن ونظف الأسطح.' },
]
const ids = (q: string) => findProcedures(q, all).map((p) => p.id)

describe('finding a procedure', () => {
  it('goes by the words of the question, titles first', () => {
    expect(ids('How do I close the till?')).toEqual(['1'])
    expect(ids('guest allergies')).toEqual(['2'])
    expect(ids('write the total of the drawer')).toEqual(['1', '2'])
  })

  it('reads Arabic with or without "the"', () => {
    expect(ids('كيف يتم اغلاق مطبخ')).toEqual(['3'])
  })

  it('finds nothing rather than something unrelated', () => {
    expect(ids('parking for bicycles')).toEqual([])
    expect(ids('a to of')).toEqual([])
  })
})
