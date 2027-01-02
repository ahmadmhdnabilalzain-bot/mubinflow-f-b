import { describe, expect, it } from 'vitest'
import { areaAt, covers, distanceKm, fromKm, hasShape, toKm } from '../src/geo.ts'

const marina = { lat: 25.0805, lng: 55.1403 }

describe('delivery areas', () => {
  it('measures city distances and converts to the drawing and back', () => {
    // Dubai Marina to the Burj Khalifa is a little under 22 km.
    expect(distanceKm(marina, { lat: 25.1972, lng: 55.2744 })).toBeGreaterThan(18)
    expect(distanceKm(marina, { lat: 25.1972, lng: 55.2744 })).toBeLessThan(23)
    const point = fromKm(marina, 3, -2)
    const back = toKm(marina, point)
    expect(back.east).toBeCloseTo(3, 6)
    expect(back.north).toBeCloseTo(-2, 6)
    expect(distanceKm(marina, point)).toBeCloseTo(Math.hypot(3, 2), 2)
  })

  it('holds a point by radius or by outline, and says nothing for a name alone', () => {
    const near = fromKm(marina, 1, 1)
    const far = fromKm(marina, 6, 0)
    expect(covers({ radiusKm: 3 }, marina, near)).toBe(true)
    expect(covers({ radiusKm: 3 }, marina, far)).toBe(false)
    expect(covers({ radiusKm: 3 }, null, near)).toBeNull()
    // A square from 4 to 8 km east.
    const square = [fromKm(marina, 4, -2), fromKm(marina, 8, -2), fromKm(marina, 8, 2), fromKm(marina, 4, 2)]
    expect(covers({ outline: square }, marina, far)).toBe(true)
    expect(covers({ outline: square }, marina, near)).toBe(false)
    expect(covers({}, marina, near)).toBeNull()
    expect(hasShape({ outline: square.slice(0, 2) })).toBe(false)
  })

  it('picks the first area that holds it', () => {
    const areas = [
      { name: 'near', radiusKm: 2 },
      { name: 'wide', radiusKm: 10 },
    ]
    expect(areaAt(areas, marina, fromKm(marina, 1, 0))?.name).toBe('near')
    expect(areaAt(areas, marina, fromKm(marina, 5, 0))?.name).toBe('wide')
    expect(areaAt(areas, marina, fromKm(marina, 15, 0))).toBeUndefined()
  })
})
