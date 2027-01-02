import type { Dated } from './rule.ts'

/**
 * Delivery riders, beyond the permit (docs/research/02, L6 and L7). The age and vehicle figures are a Dubai
 * guideline seen at second hand, so they are warned about and stop nobody.
 */
export const DUBAI_RIDER: Dated & { minAge: number; maxAge: number; maxBikeAgeYears: number } = {
  validFrom: '2022-01-01',
  source: 'RTA Dubai delivery rider guideline, 2022 (secondary report)',
  confidence: 'reported',
  minAge: 21,
  maxAge: 55,
  maxBikeAgeYears: 4,
}

/** Uniform, no backpack, no passenger, signed in to the approved vehicle system. */
export const RIDER_KIT: Dated = {
  validFrom: '2027-01-01',
  source: 'Cabinet Decision 174/2026, Art. 10',
  confidence: 'official',
}

export type RoadNotice = 'fast_lane' | 'fast_roads'
export const ROAD_NOTICES: readonly (Dated & { emirate: 'DXB' | 'AUH'; notice: RoadNotice })[] = [
  {
    emirate: 'DXB',
    notice: 'fast_lane',
    validFrom: '2025-11-01',
    source: 'RTA Dubai: no delivery bikes in the fast lanes (secondary report)',
    confidence: 'reported',
  },
  {
    emirate: 'AUH',
    notice: 'fast_roads',
    validFrom: '2026-05-15',
    source: 'ITC Abu Dhabi: no delivery bikes on roads of 120 km/h and above (secondary report)',
    confidence: 'reported',
  },
]

/** What a rider is told in this emirate today. */
export const roadNotices = (emirate: string, day: string): RoadNotice[] =>
  ROAD_NOTICES.filter((r) => r.emirate === emirate && r.validFrom <= day).map((r) => r.notice)

export type RiderWarning = 'rider_age' | 'vehicle_age' | 'no_certificate'

/** What in the register does not fit the Dubai guideline. Nothing is said elsewhere, or about cars' age. */
export function riderWarnings(
  rider: { vehicle: string; birthDate: string | null; vehicleYear: number | null; certified: boolean },
  emirate: string,
  day: string,
): RiderWarning[] {
  if (emirate !== 'DXB' || rider.vehicle !== 'motorcycle' || day < DUBAI_RIDER.validFrom) return []
  const out: RiderWarning[] = []
  if (rider.birthDate) {
    const age =
      Number(day.slice(0, 4)) -
      Number(rider.birthDate.slice(0, 4)) -
      (day.slice(5) < rider.birthDate.slice(5) ? 1 : 0)
    if (age < DUBAI_RIDER.minAge || age > DUBAI_RIDER.maxAge) out.push('rider_age')
  }
  if (rider.vehicleYear && Number(day.slice(0, 4)) - rider.vehicleYear > DUBAI_RIDER.maxBikeAgeYears)
    out.push('vehicle_age')
  if (!rider.certified) out.push('no_certificate')
  return out
}
