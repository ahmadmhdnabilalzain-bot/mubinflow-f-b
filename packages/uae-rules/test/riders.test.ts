import { describe, expect, it } from 'vitest'
import { riderWarnings, roadNotices } from '../src/index.ts'

describe('delivery riders', () => {
  it('warns in Dubai of a rider outside 21 to 55, an old motorcycle and no certificate', () => {
    const rider = { vehicle: 'motorcycle', birthDate: '2006-06-01', vehicleYear: 2022, certified: false }
    expect(riderWarnings(rider, 'DXB', '2027-01-01')).toEqual(['rider_age', 'vehicle_age', 'no_certificate'])
    expect(riderWarnings(rider, 'AUH', '2027-01-01')).toEqual([])
    expect(riderWarnings({ ...rider, vehicle: 'car' }, 'DXB', '2027-01-01')).toEqual([])
    const fits = { vehicle: 'motorcycle', birthDate: '1990-01-01', vehicleYear: 2023, certified: true }
    expect(riderWarnings(fits, 'DXB', '2027-01-01')).toEqual([])
  })

  it('tells riders of the road rule of their emirate from its day', () => {
    expect(roadNotices('DXB', '2025-10-31')).toEqual([])
    expect(roadNotices('DXB', '2025-11-01')).toEqual(['fast_lane'])
    expect(roadNotices('AUH', '2026-05-15')).toEqual(['fast_roads'])
  })
})
