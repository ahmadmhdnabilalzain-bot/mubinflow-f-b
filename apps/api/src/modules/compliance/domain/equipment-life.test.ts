import { describe, expect, it } from 'vitest'
import { adviseMachine, type MachineFacts } from './equipment-life.ts'

const machine = (extra: Partial<MachineFacts> = {}) =>
  adviseMachine({
    ageMonths: 24,
    newPriceFils: 400_000,
    lifeYears: 8,
    repairs: 0,
    repairCostFils: 0,
    daysOut: 0,
    ...extra,
  })

describe('repair or replace', () => {
  it('keeps a machine that gives no trouble', () => {
    expect(machine({ repairs: 1, repairCostFils: 50_000, daysOut: 2 })).toEqual({
      advice: 'keep',
      reasons: [],
    })
  })

  it('watches one sign of trouble', () => {
    expect(machine({ repairCostFils: 100_000 })).toEqual({ advice: 'watch', reasons: ['cost'] })
    expect(machine({ repairs: 2 })).toEqual({ advice: 'watch', reasons: ['often'] })
    expect(machine({ daysOut: 7 })).toEqual({ advice: 'watch', reasons: ['days_out'] })
    expect(machine({ ageMonths: 96 })).toEqual({ advice: 'watch', reasons: ['old'] })
  })

  it('says replace when repairs reach half a new one', () => {
    expect(machine({ repairCostFils: 200_000 }).advice).toBe('replace')
    expect(machine({ repairCostFils: 199_999 }).advice).toBe('watch')
  })

  it('says replace for an old machine that breaks, or one often broken for long', () => {
    expect(machine({ ageMonths: 96, repairs: 2 }).advice).toBe('replace')
    expect(machine({ repairs: 3, daysOut: 14 }).advice).toBe('replace')
    expect(machine({ repairs: 3, daysOut: 13 }).advice).toBe('watch')
  })

  it('judges by what is known when price or age are missing', () => {
    const bare = { newPriceFils: null, ageMonths: null, lifeYears: null }
    expect(machine({ ...bare, repairCostFils: 900_000 })).toEqual({ advice: 'keep', reasons: [] })
    expect(machine({ ...bare, repairs: 3, daysOut: 20 }).advice).toBe('replace')
  })
})
