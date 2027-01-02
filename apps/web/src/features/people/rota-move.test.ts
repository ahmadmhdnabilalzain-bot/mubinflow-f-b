import { describe, expect, it } from 'vitest'
import { nextSpot } from './rota-move.ts'

describe('moving a shift with the keyboard', () => {
  const at = { row: 1, column: 3 }

  it('goes up, down and along the week, mirrored in Arabic', () => {
    expect(nextSpot(at, 'ArrowDown', 4, 7, false)).toEqual({ row: 2, column: 3 })
    expect(nextSpot(at, 'ArrowRight', 4, 7, false)).toEqual({ row: 1, column: 4 })
    expect(nextSpot(at, 'ArrowRight', 4, 7, true)).toEqual({ row: 1, column: 2 })
    expect(nextSpot(at, 'ArrowLeft', 4, 7, true)).toEqual({ row: 1, column: 4 })
  })

  it('stops at the edges and ignores other keys', () => {
    expect(nextSpot({ row: 0, column: 0 }, 'ArrowUp', 4, 7, false)).toEqual({ row: 0, column: 0 })
    expect(nextSpot({ row: 3, column: 6 }, 'ArrowRight', 4, 7, false)).toEqual({ row: 3, column: 6 })
    expect(nextSpot(at, 'a', 4, 7, false)).toBe(at)
  })
})
