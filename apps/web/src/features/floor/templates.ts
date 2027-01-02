import type { Room, RoomElement, RoomElementKind, VenueType } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'

/** Starting shapes: plain data. Only the room and what is built into it; tables are the venue's own. */
export const SHAPES = ['restaurant', 'cafe', 'bar', 'nightclub', 'shisha', 'terrace', 'pool'] as const
export type Shape = (typeof SHAPES)[number]

type Piece = [RoomElementKind, number, number, number, number, number?]

const WALL = 20
/** Four walls with a door in the bottom one. */
const walls = (w: number, h: number): Piece[] => [
  ['wall', 0, 0, w, WALL],
  ['wall', 0, h - WALL, w, WALL],
  ['wall', 0, 0, WALL, h],
  ['wall', w - WALL, 0, WALL, h],
  ['door', w / 2 - 75, h - WALL, 150, WALL],
]

const PLANS: Record<Shape, { width: number; height: number; pieces: Piece[] }> = {
  restaurant: {
    width: 1600,
    height: 1200,
    pieces: [
      ...walls(1600, 1200),
      ['window', 200, 0, 400, WALL],
      ['window', 1000, 0, 400, WALL],
      ['bar', 1250, 150, 250, 80],
      ['toilets', 30, 950, 200, 200],
      ['plant', 40, 40, 60, 60],
      ['plant', 1500, 1100, 60, 60],
    ],
  },
  cafe: {
    width: 1000,
    height: 800,
    pieces: [...walls(1000, 800), ['window', 150, 0, 700, WALL], ['bar', 700, 500, 260, 90]],
  },
  bar: {
    width: 1400,
    height: 1000,
    pieces: [
      ...walls(1400, 1000),
      ['bar', 100, 100, 600, 100],
      ['stage', 1000, 40, 360, 220],
      ['toilets', 1170, 770, 200, 200],
    ],
  },
  nightclub: {
    width: 1800,
    height: 1400,
    pieces: [
      ...walls(1800, 1400),
      ['stage', 650, 40, 500, 260],
      ['bar', 40, 400, 100, 600],
      ['bar', 1660, 400, 100, 600],
      ['toilets', 40, 1150, 240, 220],
      ['stairs', 1520, 1100, 220, 240],
    ],
  },
  shisha: {
    width: 1400,
    height: 1000,
    pieces: [
      ...walls(1400, 1000),
      ['window', 200, 0, 1000, WALL],
      ['bar', 40, 40, 220, 80],
      ['plant', 1300, 40, 60, 60],
    ],
  },
  terrace: {
    width: 1500,
    height: 900,
    pieces: [
      ['wall', 0, 0, 1500, WALL],
      ['door', 650, 0, 200, WALL],
      ['plant', 20, 800, 60, 60],
      ['plant', 400, 800, 60, 60],
      ['plant', 800, 800, 60, 60],
      ['plant', 1200, 800, 60, 60],
    ],
  },
  pool: {
    width: 2000,
    height: 1400,
    pieces: [
      ['wall', 0, 0, 2000, WALL],
      ['door', 100, 0, 200, WALL],
      ['pool', 550, 400, 900, 500],
      ['bar', 1650, 100, 300, 100],
      ['toilets', 40, 1150, 220, 220],
    ],
  },
}

export function shapeRoom(shape: Shape, backdrop: Room['backdrop']): Room {
  const plan = PLANS[shape]
  const elements: RoomElement[] = plan.pieces.map(([kind, x, y, width, height, rotation]) => ({
    id: newId(),
    kind,
    x,
    y,
    width,
    height,
    rotation: rotation ?? 0,
  }))
  return { width: plan.width, height: plan.height, elements, backdrop }
}

/** The shape a venue of this kind would want first. */
export function firstShape(venues: readonly VenueType[], outdoor: boolean): Shape {
  const has = (v: VenueType) => venues.includes(v)
  if (has('beach_club')) return 'pool'
  if (outdoor) return 'terrace'
  if (has('nightclub')) return 'nightclub'
  if (has('bar') || has('lounge')) return 'bar'
  if (has('shisha')) return 'shisha'
  if (has('cafe') || has('bakery')) return 'cafe'
  return 'restaurant'
}

/** The size a new thing starts with. */
export const NEW_SIZE: Record<RoomElementKind, { width: number; height: number }> = {
  wall: { width: 400, height: 20 },
  window: { width: 200, height: 20 },
  door: { width: 100, height: 20 },
  bar: { width: 300, height: 80 },
  stage: { width: 400, height: 220 },
  pool: { width: 500, height: 300 },
  stairs: { width: 120, height: 250 },
  toilets: { width: 200, height: 180 },
  plant: { width: 60, height: 60 },
}
