/**
 * Figures about the papers and people a venue keeps: what a warning is measured against. Source for all of it:
 * docs/research/02-uae-food-safety-licensing-labour-privacy.md.
 */
import type { Emirate } from '@mubinflow/contracts'
import type { Dated } from './rule.ts'

const R = 'Research 02'

export const INSPECTION_GRADE = {
  emirates: ['DXB'] as readonly Emirate[],
  /** Dubai Municipality permits need one of these. */
  passing: ['A', 'B', 'C'] as readonly string[],
  validFrom: '2019-01-01',
  source: `${R} §2.1: FoodWatch grade A, B or C needed for DM permits`,
  confidence: 'official' as const,
} satisfies Dated & { emirates: readonly Emirate[]; passing: readonly string[] }

/** Whether a grade written down for a visit is too low for permits. A grade that is not a letter says nothing. */
export function gradeBelowPermit(emirate: Emirate, day: string, grade: string | null): boolean {
  const rule = INSPECTION_GRADE
  if (!grade || !rule.emirates.includes(emirate) || day < rule.validFrom) return false
  const letter = /^\s*(?:grade\s*)?([A-F])\s*$/i.exec(grade)?.[1]?.toUpperCase()
  return !!letter && !rule.passing.includes(letter)
}

/** The guide says a refresher every three years, the 2013 Code every year. Three is kept, and one is warned. */
export const FOOD_REFRESHER = {
  ruleKey: 'basic_training_dxb',
  warnAfterMonths: 12,
  validFrom: '2013-01-01',
  source: `${R} §2.2: GU64 says 3 years, the 2013 Food Code says 1 year`,
  confidence: 'unclear' as const,
} satisfies Dated & { ruleKey: string; warnAfterMonths: number }

/** Dubai: a certified person in charge who leaves is replaced, and the replacement certified, within these days. */
export const IN_CHARGE_GRACE = {
  emirates: ['DXB'] as readonly Emirate[],
  replaceWithinDays: 30,
  certifyWithinDays: 45,
  validFrom: '2013-01-01',
  source: `${R} §2.2: Dubai Food Code 2013 and GU64`,
  confidence: 'official' as const,
} satisfies Dated & { emirates: readonly Emirate[]; replaceWithinDays: number; certifyWithinDays: number }

/** Sharjah: every handler and at least this many managers trained in good hygiene practice. */
export const TRAINED_MANAGERS = {
  emirates: ['SHJ'] as readonly Emirate[],
  count: 2,
  ruleKey: 'ghp_managers_shj',
  validFrom: '2019-01-01',
  source: `${R} §2.2: Sharjah Food Control Manual`,
  confidence: 'official' as const,
} satisfies Dated & { emirates: readonly Emirate[]; count: number; ruleKey: string }

/** Dubai: the trade licence holds this long before a special event, when its permit is asked for. */
export const EVENT_LICENCE = {
  emirates: ['DXB'] as readonly Emirate[],
  validDaysBefore: 28,
  validFrom: '2019-01-01',
  source: `${R} §2.1: DET event permit`,
  confidence: 'official' as const,
} satisfies Dated & { emirates: readonly Emirate[]; validDaysBefore: number }

/** Where a show or special event is not announced before the performers are on record. */
export function performersNeeded(
  emirate: Emirate,
  night: { entertainment: boolean; special: boolean },
): boolean {
  // Abu Dhabi: any performer (DCT manual 2024). Dubai: the one-off event permit asks for their details.
  if (!night.entertainment) return false
  return emirate === 'AUH' || (emirate === 'DXB' && night.special)
}

/**
 * The music licence fee of MR 136/2026. Its collection is postponed with no new date and sources differ on the
 * tiers, so this is what to expect, not a bill.
 */
export const MUSIC_FEE = {
  bySeats: [
    { upTo: 50, fils: 150_000 },
    { upTo: 100, fils: 270_000 },
    { upTo: 200, fils: 480_000 },
  ] as readonly { upTo: number; fils: number }[],
  djCapFils: 800_000,
  validFrom: '2026-01-01',
  source: `${R} §9: MR 136 of 2026 as reported by Khaleej Times`,
  confidence: 'reported' as const,
} satisfies Dated & { bySeats: readonly { upTo: number; fils: number }[]; djCapFils: number }

/** Sharjah: food is put out this long before iftar, in closed glass cases at least this high. */
export const RAMADAN_DISPLAY = {
  emirates: ['SHJ'] as readonly Emirate[],
  hoursBeforeIftar: 3,
  caseHeightCm: 100,
  validFrom: '2026-01-01',
  source: `${R} §9: Sharjah Municipality permits of 2026`,
  confidence: 'official' as const,
} satisfies Dated & { emirates: readonly Emirate[]; hoursBeforeIftar: number; caseHeightCm: number }

/** From what time food may be on display, for an iftar at this time. */
export function displayFrom(iftar: string): string {
  const minutes = Number(iftar.slice(0, 2)) * 60 + Number(iftar.slice(3, 5))
  const from = (minutes - RAMADAN_DISPLAY.hoursBeforeIftar * 60 + 1440) % 1440
  return `${String(Math.floor(from / 60)).padStart(2, '0')}:${String(from % 60).padStart(2, '0')}`
}
