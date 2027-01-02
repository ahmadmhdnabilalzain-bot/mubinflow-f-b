import { describe, expect, it } from 'vitest'
import { FOOD_PENALTIES, RECEIVING_RULES } from '../src/index.ts'
import * as safety from '../src/safety.ts'

/** Figures the software chose for itself, which no law gives, and shorter names of dated ones. */
const NOT_LAW = ['GRACE_MINUTES', 'RECHECK_MINUTES', 'REHEAT_WITHIN_MINUTES', 'FOOD_RECORD_YEARS']

const dated = (rule: object, name: string) => {
  const r = rule as { validFrom?: string; source?: string; confidence?: string }
  expect(r.validFrom, `${name} has no start date`).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  expect(r.source?.length, `${name} has no source`).toBeGreaterThan(5)
  expect(['official', 'reported', 'unclear'], name).toContain(r.confidence)
}

describe('every food safety limit', () => {
  it('says from when it applies and where it comes from', () => {
    for (const [kind, rule] of Object.entries(safety.CHECK_RULES)) dated(rule, kind)
    for (const rule of [...RECEIVING_RULES, ...FOOD_PENALTIES]) dated(rule, JSON.stringify(rule))
    const { COOLING, REHEATING, HOT_HOLDING_AUH, OUT_OF_CONTROL, THAWING } = safety
    const { DELIVERY_TRANSIT, CHILLED_LABEL, FOOD_RECORDS } = safety
    const others = {
      COOLING,
      REHEATING,
      HOT_HOLDING_AUH,
      OUT_OF_CONTROL,
      THAWING,
      DELIVERY_TRANSIT,
      CHILLED_LABEL,
      FOOD_RECORDS,
    }
    for (const [name, rule] of Object.entries(others)) dated(rule, name)
  })

  it('is not written as a bare number beside them', () => {
    const bare = Object.entries(safety).filter(([, value]) => typeof value === 'number')
    expect(bare.map(([name]) => name).filter((name) => !NOT_LAW.includes(name))).toEqual([])
  })
})
