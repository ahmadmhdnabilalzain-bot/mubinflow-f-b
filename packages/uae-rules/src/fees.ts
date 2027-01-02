import type { Emirate } from '@mubinflow/contracts'
import type { BasisPoints } from '@mubinflow/core'
import { type Dated, inForce } from './rule.ts'

export interface FeeRule extends Dated {
  key: string
  emirate: Emirate
  /** Who the fee is paid to, as a statement names it. */
  authority: { name: string; nameAr: string }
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

const TOURISM = {
  AJM: { name: 'Ajman Department of Tourism Development', nameAr: 'دائرة التنمية السياحية في عجمان' },
  FUJ: { name: 'Fujairah Tourism and Antiquities Department', nameAr: 'دائرة السياحة والآثار في الفجيرة' },
  UAQ: { name: 'Umm Al Quwain tourism authority', nameAr: 'الجهة المعنية بالسياحة في أم القيوين' },
}

/** Municipality and tourism fees on food and drinks. Details: docs/research/01, section 3. */
export const FEE_RULES: readonly FeeRule[] = [
  {
    key: 'difc_authority_fee',
    authority: { name: 'DIFC Authority', nameAr: 'سلطة مركز دبي المالي العالمي' },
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
    authority: { name: 'Dubai Municipality', nameAr: 'بلدية دبي' },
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
    authority: {
      name: 'Ras Al Khaimah Tourism Development Authority',
      nameAr: 'هيئة رأس الخيمة لتنمية السياحة',
    },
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
    authority: { name: 'Sharjah City Municipality', nameAr: 'بلدية مدينة الشارقة' },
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
      authority: TOURISM[emirate],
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

export const VAT_RATE: Dated & { rateBp: BasisPoints } = {
  rateBp: 500,
  validFrom: '2018-01-01',
  source:
    'Federal Decree-Law 8 of 2017, https://mof.gov.ae/wp-content/uploads/2025/12/Federal-Decree-Law-No.-8-of-2017-and-amendments-en-3.12.25.pdf',
  confidence: 'official',
}
/**
 * The standard rate over time, oldest first. A change of the law is a new row here: the row before it gets its last
 * day, and everything dated keeps the rate of its own day.
 */
export const VAT_RATES: readonly (typeof VAT_RATE)[] = [VAT_RATE]

/** The standard rate of a supply made on a day. Before VAT began there was none. */
export const vatRateOn = (day: string, rates: readonly (typeof VAT_RATE)[] = VAT_RATES): BasisPoints =>
  inForce(rates, day)?.rateBp ?? 0

/** The newest rate, for what is not tied to a day, such as an example on a screen. */
export const VAT_RATE_BP: BasisPoints = VAT_RATE.rateBp
