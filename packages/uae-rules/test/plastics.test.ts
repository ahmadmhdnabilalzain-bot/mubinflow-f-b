import { describe, expect, it } from 'vitest'
import { plasticBan } from '../src/index.ts'

describe('single-use bans', () => {
  it('bans chopsticks everywhere from 2026', () => {
    expect(plasticBan('chopsticks', 'AUH', '2025-12-31')).toBeUndefined()
    expect(plasticBan('chopsticks', 'AUH', '2026-01-01')).toBeDefined()
  })

  it('bans thin bags of paper too, at 50 microns, and 57 in Dubai', () => {
    const banned = (emirate: 'AUH' | 'DXB', microns: number | null, day = '2027-01-01') =>
      plasticBan('paper_bag', emirate, day, microns)?.underMicrons
    expect(banned('AUH', 49)).toBe(50)
    expect(banned('AUH', 50)).toBeUndefined()
    expect(banned('AUH', 40, '2025-06-01')).toBeUndefined()
    expect(banned('DXB', 55)).toBe(57)
    expect(banned('DXB', 57)).toBeUndefined()
    expect(banned('DXB', 55, '2024-06-01')).toBe(57)
    expect(banned('DXB', 55, '2024-05-31')).toBeUndefined()
    // Not written down: somebody has to look.
    expect(banned('DXB', null)).toBe(57)
  })

  it('bans in Dubai from 2025 what the rest of the country bans from 2026, and containers a year later', () => {
    for (const item of ['stirrer', 'table_cover', 'foam_box', 'straw', 'cotton_bud'] as const) {
      expect(plasticBan(item, 'DXB', '2024-12-31')).toBeUndefined()
      expect(plasticBan(item, 'DXB', '2025-01-01')).toMatchObject({ emirate: 'DXB' })
    }
    expect(plasticBan('straw', 'AUH', '2025-01-01')).toBeUndefined()
    expect(plasticBan('container', 'DXB', '2025-12-31')).toBeUndefined()
    expect(plasticBan('container', 'DXB', '2026-01-01')).toBeDefined()
    expect(plasticBan('container', 'AUH', '2027-01-01')).toBeUndefined()
  })
})
