import type { Placement, PlanTable } from '@mubinflow/contracts'

export const SNAP = 10
export const TURN = 15

const snap = (value: number) => Math.round(value / SNAP) * SNAP
export const within = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
export const place = (t: PlanTable): Placement => ({
  x: t.x,
  y: t.y,
  width: t.width,
  height: t.height,
  rotation: t.rotation,
  shape: t.shape,
})

export type Gesture = 'move' | 'resize' | 'rotate'

/** Anything that stands on the plan. Centimetres and degrees. */
export interface Box {
  x: number
  y: number
  width: number
  height: number
  rotation: number
}

export interface Sides {
  min: number
  max: number
}
const TABLE_SIDES: Sides = { min: 40, max: 600 }
/** Walls are thin and long; a pool is large. */
export const ELEMENT_SIDES: Sides = { min: 10, max: 5000 }

/** Moves, resizes or turns something by a pointer travelling (dx, dy) centimetres on the plan. */
export function dragTable<T extends Box>(
  from: T,
  gesture: Gesture,
  dx: number,
  dy: number,
  pointer: { x: number; y: number },
  sides: Sides = TABLE_SIDES,
): T {
  if (gesture === 'move') {
    return { ...from, x: within(snap(from.x + dx), 0, 5000), y: within(snap(from.y + dy), 0, 5000) }
  }
  if (gesture === 'rotate') {
    const centre = { x: from.x + from.width / 2, y: from.y + from.height / 2 }
    // The handle sits above the table, so straight up is no rotation.
    const degrees = (Math.atan2(pointer.y - centre.y, pointer.x - centre.x) * 180) / Math.PI + 90
    return { ...from, rotation: (((Math.round(degrees / TURN) * TURN) % 360) + 360) % 360 }
  }
  // The handle follows the finger along the table's own sides, however it is turned.
  const angle = (-from.rotation * Math.PI) / 180
  const along = dx * Math.cos(angle) - dy * Math.sin(angle)
  const across = dx * Math.sin(angle) + dy * Math.cos(angle)
  const width = within(snap(from.width + along), sides.min, sides.max)
  const height = within(snap(from.height + across), sides.min, sides.max)
  return { ...from, width, height }
}

/** What a key does to the focused thing, or null for a key that does nothing here. */
export function keyMove<T extends Box>(
  from: T,
  key: string,
  shift: boolean,
  sides: Sides = TABLE_SIDES,
): T | null {
  const step: Record<string, [number, number]> = {
    ArrowLeft: [-SNAP, 0],
    ArrowRight: [SNAP, 0],
    ArrowUp: [0, -SNAP],
    ArrowDown: [0, SNAP],
  }
  const by = step[key]
  if (by) return dragTable(from, shift ? 'resize' : 'move', by[0], by[1], { x: 0, y: 0 }, sides)
  if (key === 'r' || key === 'R') {
    return { ...from, rotation: (from.rotation + (shift ? 360 - TURN : TURN)) % 360 }
  }
  return null
}
