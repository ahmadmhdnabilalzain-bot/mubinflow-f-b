import type { Emirate } from '@mubinflow/contracts'
import type { BasisPoints } from '@mubinflow/core'
import { type Dated, inForce } from './rule.ts'

export interface FeeRule extends Dated {
  key: string
  emirate: Emirate
  /** Free zones with their own fee, such as DIFC. Left out: anywhere in the emirate. */
  zone?: string
  appliesTo: 'hotel' | 'hotel_or_alcohol_licensed'
  rateBp: BasisPoints
  /** The monthly statement is due by this day of the next month. */
  fileByDay?: number
  /** The owner has to confirm with the authority before it is charged. */
  ask: boolean
  /** No rate was confirmed anywhere: the page must not fill one in. rateBp only records what was reported. */
  noDefault?: boolean
}

/** Municipality and tourism fees on food and drinks. Details: docs/research/01, section 3. */
export const FEE_RULES: readonly FeeRule[] = [
  {
    key: 'difc_authority_fee',
    emirate: 'DXB',
    zone: 'difc',
    appliesTo: 'hotel_or_alcohol_licensed',
    rateBp: 700,
    ask: true,
    validFrom: '2025-01-01',
    source: 'DIFC Operating Regulations, 2025 revision',
    confidence: 'official',
  },
  {
    key: 'dubai_municipality_fee',
    emirate: 'DXB',
    appliesTo: 'hotel_or_alcohol_licensed',
    rateBp: 700,
    // Waived during 2026. No official end date was found.
    ask: true,
    validFrom: '2019-07-01',
    source: 'Dubai Decree 27 of 2019; relief of 21 May 2026',
    confidence: 'unclear',
  },
  {
    key: 'rak_destination_fee',
    emirate: 'RAK',
    appliesTo: 'hotel_or_alcohol_licensed',
    rateBp: 700,
    fileByDay: 14,
    ask: true,
    validFrom: '2021-05-01',
    source: 'Ras Al Khaimah Law 3 of 2021',
    confidence: 'official',
  },
  {
    key: 'sharjah_municipality_fee',
    emirate: 'SHJ',
    appliesTo: 'hotel',
    rateBp: 1000,
    fileByDay: 15,
    ask: true,
    validFrom: '2014-01-01',
    source: 'Sharjah Municipality hotel revenue guidelines',
    confidence: 'official',
  },
  ...(['AJM', 'FUJ', 'UAQ'] as const).map(
    (emirate): FeeRule => ({
      key: `${emirate.toLowerCase()}_tourism_fee`,
      emirate,
      appliesTo: 'hotel',
      rateBp: emirate === 'UAQ' ? 0 : 1000,
      ask: true,
      noDefault: true,
      validFrom: '2014-01-01',
      source: 'Press and hotel rate pages only',
      confidence: 'unclear',
    }),
  ),
]

export interface FeeContext {
  emirate: Emirate
  zone: string
  insideHotel: boolean
  alcoholLicensed: boolean
}

/** The fee a branch probably has to charge, for the owner to confirm. Undefined: none was found for this kind of venue. */
export function feeFor(branch: FeeContext, day: string): FeeRule | undefined {
  const matching = FEE_RULES.filter(
    (r) =>
      r.emirate === branch.emirate &&
      (!r.zone || r.zone === branch.zone) &&
      (branch.insideHotel || (r.appliesTo === 'hotel_or_alcohol_licensed' && branch.alcoholLicensed)),
  )
  return inForce(matching, day)
}

/** VAT, in force since 2018. */
export const VAT_RATE_BP: BasisPoints = 500
