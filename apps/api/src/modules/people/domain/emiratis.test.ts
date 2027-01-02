import { emiratiRules } from '@mubinflow/uae-rules'
import { describe, expect, it } from 'vitest'
import { emiratisation } from './emiratis.ts'

const people = (count: number, nationality: string | null = null, skilled = true) =>
  Array.from({ length: count }, () => ({ nationality, skilled }))
const rules = emiratiRules('2027-01-01')

describe('Emiratisation of one establishment', () => {
  it('asks a tenth of the skilled jobs from 50 staff, and prices each one missing by the month', () => {
    const report = emiratisation([...people(48), ...people(2, 'uae')], rules, 2026, 'ask')
    expect(report).toMatchObject({ rule: 'large', needed: 5, shortfall: 3, fineFils: 3_000_000 })
    expect(report.publishedFor).toBeNull()
    // The target was two points lower the year before, and none was published for 2027.
    expect(emiratisation(people(50), rules, 2025, 'ask').needed).toBe(4)
    expect(emiratisation(people(50), rules, 2027, 'ask')).toMatchObject({ needed: 5, publishedFor: 2026 })
  })

  it('asks two from 20 staff in a listed sector, at the last published yearly amount', () => {
    expect(emiratisation(people(25), rules, 2027, 'listed')).toMatchObject({
      rule: 'small',
      needed: 2,
      shortfall: 2,
      fineFils: 10_800_000,
      finePer: 'year',
      publishedFor: 2025,
    })
    expect(emiratisation(people(25), rules, 2027, 'not_listed').rule).toBe('none')
  })
})
