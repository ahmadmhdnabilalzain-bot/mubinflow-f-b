import type { Dated } from './rule.ts'

/**
 * Free zones with a privacy law of their own (docs/research/02, P7). The research gives ADGM's 72 hours and no
 * start date; the date here is that of the ADGM Data Protection Regulations 2021 and needs confirming.
 */
export const ADGM_BREACH: Dated & { days: number } = {
  validFrom: '2021-02-14',
  source: 'ADGM Data Protection Regulations 2021: notice within 72 hours where feasible',
  confidence: 'reported',
  days: 3,
}

export type PrivacyRegime = 'pdpl' | 'difc' | 'adgm'

/** Which law a venue's personal data falls under, from the zone it is in. */
export function privacyRegime(zone: string): PrivacyRegime {
  const name = zone.toLowerCase()
  return name.includes('difc') ? 'difc' : name.includes('adgm') ? 'adgm' : 'pdpl'
}

/** The last day to tell the ADGM regulator of a breach found on `found`. */
export const adgmBreachDue = (found: string): string =>
  new Date(Date.parse(`${found}T00:00:00Z`) + ADGM_BREACH.days * 86_400_000).toISOString().slice(0, 10)
