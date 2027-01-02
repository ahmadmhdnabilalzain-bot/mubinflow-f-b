import { describe, expect, it } from 'vitest'
import { dragTable } from './drag.ts'

const table = { x: 100, y: 100, width: 90, height: 90, rotation: 0, shape: 'square' as const }
const at = { x: 0, y: 0 }

describe('dragging a table', () => {
  it('snaps to ten centimetres and stays on the plan', () => {
    expect(dragTable(table, 'move', 14, -500, at)).toMatchObject({ x: 110, y: 0 })
  })
  it('resizes along the table’s own sides when it is turned', () => {
    expect(dragTable({ ...table, rotation: 90 }, 'resize', 0, 30, at)).toMatchObject({
      width: 120,
      height: 90,
    })
    expect(dragTable(table, 'resize', -500, 0, at).width).toBe(40)
  })
  it('turns in steps of fifteen degrees towards the pointer', () => {
    expect(dragTable(table, 'rotate', 0, 0, { x: 300, y: 145 }).rotation).toBe(90)
    expect(dragTable(table, 'rotate', 0, 0, { x: 145, y: 300 }).rotation).toBe(180)
  })
})
