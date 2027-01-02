import type { Dated } from './rule.ts'

export interface Season extends Dated {
  validTo: string
}

/**
 * Ramadan and the Eid al-Fitr days after it, when many people's habits change. The exact days follow the
 * sighting of the moon, so these are the astronomical estimates and may be a day off.
 */
export const RAMADAN_AND_EID: readonly Season[] = (
  [
    ['2026-02-18', '2026-03-22'],
    ['2027-02-08', '2027-03-12'],
    ['2028-01-28', '2028-02-29'],
    ['2029-01-16', '2029-02-17'],
    ['2030-01-05', '2030-02-07'],
    ['2030-12-26', '2031-01-27'],
    ['2031-12-15', '2032-01-17'],
  ] as const
).map(([validFrom, validTo]) => ({
  validFrom,
  validTo,
  source: 'Astronomical estimate of the Hijri month',
  confidence: 'unclear' as const,
}))
