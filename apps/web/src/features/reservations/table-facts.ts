import type { RoomElement } from '@mubinflow/contracts'

/** Whether the sun is on an area at a time of day. Null where the venue has not said. */
export function sunAt(
  area: { outdoor: boolean; sunFrom: string | null; sunTo: string | null },
  time: string,
): boolean | null {
  if (!area.outdoor || !area.sunFrom || !area.sunTo) return null
  return time >= area.sunFrom && time < area.sunTo
}

type Box = { x: number; y: number; width: number; height: number }
const middle = (b: Box) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })

/** Whole metres from a table to the nearest stage in its room, or null without a stage. */
export function stageMetres(table: Box, elements: readonly RoomElement[]): number | null {
  const from = middle(table)
  const far = elements
    .filter((e) => e.kind === 'stage')
    .map((e) => {
      const to = middle(e)
      return Math.hypot(to.x - from.x, to.y - from.y)
    })
  return far.length ? Math.max(1, Math.round(Math.min(...far) / 100)) : null
}
