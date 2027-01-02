import { describe, expect, it } from 'vitest'
import { type BranchProfile, REQUIREMENTS } from './licences.ts'
import { WALL_RULES, wallRulesFor } from './wall.ts'

const branch = (more: Partial<BranchProfile> = {}): BranchProfile => ({
  emirate: 'DXB',
  zone: 'mainland',
  venueTypes: ['restaurant'],
  insideHotel: false,
  alcoholLicensed: false,
  shishaLicensed: false,
  answers: {},
  ...more,
})
const keys = (p: BranchProfile) => wallRulesFor(p, '2027-01-01').map((r) => r.key)

describe('what must hang on the wall', () => {
  it('names only papers that are in the rule book', () => {
    const known = new Set(REQUIREMENTS.map((r) => r.key))
    expect(WALL_RULES.flatMap((r) => r.papers ?? []).filter((k) => !known.has(k))).toEqual([])
    expect(new Set(WALL_RULES.map((r) => r.key)).size).toBe(WALL_RULES.length)
  })

  it('follows the emirate and what the branch serves', () => {
    expect(keys(branch())).not.toContain('wall_shisha_age')
    expect(keys(branch({ shishaLicensed: true }))).toContain('wall_shisha_age')
    expect(keys(branch({ emirate: 'AUH' }))).toContain('wall_zadna')
    expect(keys(branch())).not.toContain('wall_zadna')
    expect(keys(branch({ answers: { pork: true } }))).toContain('wall_pork_only')
    expect(keys(branch({ emirate: 'RAK' }))).toContain('wall_fsi_rak')
  })
})
