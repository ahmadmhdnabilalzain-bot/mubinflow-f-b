/** Where something is, and whether it is inside a delivery area. Distances of a city, so the earth may be a ball. */

export interface Point {
  lat: number
  lng: number
}

export interface AreaShape {
  /** A circle around the branch. */
  radiusKm?: number | null | undefined
  /** An outline drawn by the owner. */
  outline?: readonly Point[] | null | undefined
}

const EARTH_KM = 6_371
const radians = (degrees: number) => (degrees * Math.PI) / 180

export function distanceKm(a: Point, b: Point): number {
  const lat = radians(b.lat - a.lat)
  const lng = radians(b.lng - a.lng)
  const h =
    Math.sin(lat / 2) ** 2 + Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(lng / 2) ** 2
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** East and north of the centre, in kilometres, and back. */
export function toKm(centre: Point, point: Point): { east: number; north: number } {
  return {
    east: radians(point.lng - centre.lng) * EARTH_KM * Math.cos(radians(centre.lat)),
    north: radians(point.lat - centre.lat) * EARTH_KM,
  }
}

export function fromKm(centre: Point, east: number, north: number): Point {
  const degrees = (km: number, radius: number) => (km / radius) * (180 / Math.PI)
  return {
    lat: centre.lat + degrees(north, EARTH_KM),
    lng: centre.lng + degrees(east, EARTH_KM * Math.cos(radians(centre.lat))),
  }
}

/** Counts the sides a line going east crosses: an odd number means inside. */
function insideOutline(point: Point, outline: readonly Point[]): boolean {
  let inside = false
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const a = outline[i] as Point
    const b = outline[j] as Point
    if (a.lat > point.lat === b.lat > point.lat) continue
    if (point.lng < a.lng + ((point.lat - a.lat) / (b.lat - a.lat)) * (b.lng - a.lng)) inside = !inside
  }
  return inside
}

export const hasShape = (area: AreaShape): boolean =>
  Boolean(area.radiusKm) || (area.outline?.length ?? 0) >= 3

/** Null: this area is only a name, or a circle without a centre, so a position says nothing about it. */
export function covers(area: AreaShape, centre: Point | null, point: Point): boolean | null {
  if (area.outline && area.outline.length >= 3) return insideOutline(point, area.outline)
  if (area.radiusKm && centre) return distanceKm(centre, point) <= area.radiusKm
  return null
}

/** The first area, in the order the owner listed them, that holds the point. Put the near, cheaper ones first. */
export const areaAt = <T extends AreaShape>(areas: readonly T[], centre: Point | null, point: Point) =>
  areas.find((a) => covers(a, centre, point) === true)
