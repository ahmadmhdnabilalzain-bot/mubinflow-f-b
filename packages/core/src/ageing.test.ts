import { describe, expect, it } from 'vitest'
import { ageGroup } from './ageing.ts'

describe('how old a bill is', () => {
  it('counts from the due date, which is not yet late', () => {
    const of = (due: string) => ageGroup(due, '2027-04-15')
    expect([
      of('2027-05-01'),
      of('2027-04-15'),
      of('2027-04-14'),
      of('2027-03-16'),
      of('2027-03-15'),
    ]).toEqual(['not_due', 'not_due', 'up_to_30', 'up_to_30', 'up_to_60'])
    expect([of('2027-02-14'), of('2027-01-15'), of('2027-01-14')]).toEqual([
      'up_to_60',
      'up_to_90',
      'over_90',
    ])
  })
})
