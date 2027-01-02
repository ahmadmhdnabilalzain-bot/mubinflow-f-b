import { describe, expect, it } from 'vitest'
import { firstDayTasks, taskHow } from './first-day.ts'

describe('a first shift', () => {
  it('puts a waiter on the practice till and a cook on the kitchen screen', () => {
    expect(firstDayTasks('waiter').filter((t) => taskHow(t) === 'till')).toEqual([
      'practice_order',
      'practice_send',
      'practice_pay',
    ])
    expect(firstDayTasks('cook')).toContain('kitchen_screen')
    expect(firstDayTasks('cook').some((t) => taskHow(t) === 'till')).toBe(false)
    expect(firstDayTasks('cleaner')).toEqual(['clock', 'safety', 'hygiene', 'allergy', 'team'])
  })
})
