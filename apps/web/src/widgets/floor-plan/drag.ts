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

/** Moves, resizes or turns a table by a pointer travelling (dx, dy) centimetres on the plan. */
export function dragTable(
  from: Placement,
  gesture: Gesture,
  dx: number,
  dy: number,
  pointer: { x: number; y: number },
): Placement {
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
  const width = within(snap(from.width + along), 40, 600)
  const height = within(snap(from.height + across), 40, 600)
  return { ...from, width, height }
}
