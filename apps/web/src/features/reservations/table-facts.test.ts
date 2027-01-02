import { describe, expect, it } from 'vitest'
import { stageMetres, sunAt } from './table-facts.ts'

const terrace = { outdoor: true, sunFrom: '11:00', sunTo: '16:00' }

describe('what a guest is told of a table', () => {
  it('says sun or shade for the chosen hour, and nothing where nobody said', () => {
    expect(sunAt(terrace, '11:00')).toBe(true)
    expect(sunAt(terrace, '16:00')).toBe(false)
    expect(sunAt({ ...terrace, sunTo: null }, '12:00')).toBeNull()
    expect(sunAt({ ...terrace, outdoor: false }, '12:00')).toBeNull()
  })

  it('measures from the middle of the table to the nearest stage', () => {
    const stage = { id: 's', kind: 'stage' as const, x: 400, y: 0, width: 200, height: 100, rotation: 0 }
    const table = { x: 0, y: 0, width: 100, height: 100 }
    expect(stageMetres(table, [stage, { ...stage, x: 900 }])).toBe(5)
    expect(stageMetres(table, [{ ...stage, kind: 'bar' }])).toBeNull()
  })
})
