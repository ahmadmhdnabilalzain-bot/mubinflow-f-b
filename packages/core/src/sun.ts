/**
 * When the sun sets at a place, worked out without a connection (the NOAA sunrise equation). Maghrib is sunset.
 * Good to about a minute in the Gulf; official calendars add their own rounding, so a time somebody typed in wins.
 */

import type { Point } from './geo.ts'

const DAY = 86_400_000
const radians = (degrees: number) => (degrees * Math.PI) / 180
const degrees = (rad: number) => (rad * 180) / Math.PI

/** The sun's upper edge on the horizon, with the air bending its light: 50 arc minutes below. */
const HORIZON_DEGREES = -0.833

/** Sunset of the calendar day "YYYY-MM-DD" at the place. Null where the sun does not set that day. */
export function sunsetAt(date: string, place: Point): Date | null {
  // Julian day of noon at the place's own longitude.
  const noonUtc = Date.parse(`${date}T12:00:00Z`)
  const julian = noonUtc / DAY + 2_440_587.5 - place.lng / 360
  const t = (julian - 2_451_545) / 36_525
  const meanLongitude = (280.46646 + t * (36_000.76983 + t * 0.0003032)) % 360
  const meanAnomaly = radians(357.52911 + t * (35_999.05029 - 0.0001537 * t))
  const eccentricity = 0.016708634 - t * (0.000042037 + 0.0000001267 * t)
  const centre =
    Math.sin(meanAnomaly) * (1.914602 - t * (0.004817 + 0.000014 * t)) +
    Math.sin(2 * meanAnomaly) * (0.019993 - 0.000101 * t) +
    Math.sin(3 * meanAnomaly) * 0.000289
  const node = radians(125.04 - 1_934.136 * t)
  const apparentLongitude = radians(meanLongitude + centre - 0.00569 - 0.00478 * Math.sin(node))
  const obliquity = radians(
    23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60 + 0.00256 * Math.cos(node),
  )
  const declination = Math.asin(Math.sin(obliquity) * Math.sin(apparentLongitude))
  const y = Math.tan(obliquity / 2) ** 2
  const l = radians(meanLongitude)
  const equationOfTimeMinutes =
    4 *
    degrees(
      y * Math.sin(2 * l) -
        2 * eccentricity * Math.sin(meanAnomaly) +
        4 * eccentricity * y * Math.sin(meanAnomaly) * Math.cos(2 * l) -
        0.5 * y * y * Math.sin(4 * l) -
        1.25 * eccentricity * eccentricity * Math.sin(2 * meanAnomaly),
    )
  const latitude = radians(place.lat)
  const cosHourAngle =
    Math.sin(radians(HORIZON_DEGREES)) / (Math.cos(latitude) * Math.cos(declination)) -
    Math.tan(latitude) * Math.tan(declination)
  if (cosHourAngle < -1 || cosHourAngle > 1) return null
  const solarNoonMinutes = 720 - 4 * place.lng - equationOfTimeMinutes
  const setMinutes = solarNoonMinutes + 4 * degrees(Math.acos(cosHourAngle))
  return new Date(Date.parse(`${date}T00:00:00Z`) + Math.round(setMinutes) * 60_000)
}
