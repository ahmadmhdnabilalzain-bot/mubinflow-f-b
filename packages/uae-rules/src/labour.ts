import { type BasisPoints, type Fils, UAE_OFFSET_MINUTES } from '@mubinflow/core'
import { type Dated, inForce } from './rule.ts'

/**
 * Private-sector labour rules (onshore UAE). Details: docs/research/02, sections 1.3 to 1.5 and 7.
 * Figures marked "reported" or "unclear" that the research does not hold are said so in their source.
 */
export interface LabourRules extends Dated {
  dailyMinutes: number
  weeklyMinutes: number
  /** Taken off the normal day during Ramadan. */
  ramadanReductionMinutes: number
  breakAfterMinutes: number
  breakMinutes: number
  /** Most working time in any three weeks, and most overtime in a day. */
  threeWeekMinutes: number
  maxOvertimeMinutes: number
  /** Rates are of the basic hourly wage: 12500 = 125%. */
  overtimeRateBp: BasisPoints
  nightOvertimeRateBp: BasisPoints
  nightFrom: string
  nightTo: string
  /** Added on basic for a worked rest day or public holiday, on top of the day's wage. */
  restDayExtraBp: BasisPoints
  holidayExtraBp: BasisPoints
  /** A convention, not verified: a day's wage is the monthly wage divided by this. */
  dayDivisor: number
  annualLeaveDays: number
  /** Days a month between 6 and 12 months of service. */
  annualLeaveDaysPerMonthFirstYear: number
  sickFullDays: number
  sickHalfDays: number
  sickUnpaidDays: number
  maternityFullDays: number
  maternityHalfDays: number
  parentalDays: number
  bereavementDays: number
  probationMonths: number
  gratuityDaysFirstFive: number
  gratuityDaysAfterFive: number
  gratuityCapMonths: number
  finalPayWithinDays: number
}

export const LABOUR_RULES: readonly LabourRules[] = [
  {
    validFrom: '2022-02-02',
    source:
      'Federal Decree-Law 33/2021 and Cabinet Resolution 1/2022 (u.ae). Parental, bereavement and probation figures are from Arts. 9 and 32 of the decree-law, not in docs/research',
    confidence: 'reported',
    dailyMinutes: 8 * 60,
    weeklyMinutes: 48 * 60,
    ramadanReductionMinutes: 120,
    breakAfterMinutes: 5 * 60,
    breakMinutes: 60,
    threeWeekMinutes: 144 * 60,
    maxOvertimeMinutes: 120,
    overtimeRateBp: 12_500,
    nightOvertimeRateBp: 15_000,
    nightFrom: '22:00',
    nightTo: '04:00',
    restDayExtraBp: 5_000,
    holidayExtraBp: 5_000,
    dayDivisor: 30,
    annualLeaveDays: 30,
    annualLeaveDaysPerMonthFirstYear: 2,
    sickFullDays: 15,
    sickHalfDays: 30,
    sickUnpaidDays: 45,
    maternityFullDays: 45,
    maternityHalfDays: 15,
    parentalDays: 5,
    bereavementDays: 5,
    probationMonths: 6,
    gratuityDaysFirstFive: 21,
    gratuityDaysAfterFive: 30,
    gratuityCapMonths: 24,
    finalPayWithinDays: 14,
  },
]

export interface DeductionLimits extends Dated {
  /** Most that may be taken back for an advance in one month, of the monthly wage. */
  advanceRepaymentBp: BasisPoints
  /** Most days' wage a month for fines and for damage. */
  penaltyDays: number
  /** Most of the monthly wage that all deductions together may take. */
  totalBp: BasisPoints
}

export const DEDUCTION_LIMITS: readonly DeductionLimits[] = [
  {
    validFrom: '2022-02-02',
    source:
      'Federal Decree-Law 33/2021, Arts. 25 and 39. Not covered by docs/research: check the original before go-live',
    confidence: 'unclear',
    advanceRepaymentBp: 2_000,
    penaltyDays: 5,
    totalBp: 5_000,
  },
]

/** Juveniles: 15 or older, 6 hours a day, no night work, no overtime. */
export const JUVENILE = {
  minAge: 15,
  adultAge: 18,
  dailyMinutes: 6 * 60,
  nightFrom: '19:00',
  nightTo: '07:00',
  validFrom: '2022-02-02',
  source: 'Federal Decree-Law 33/2021 (docs/research/02, 1.3)',
  confidence: 'official',
} as const

/** Jobs that sell, serve or handle drink. Which jobs those are is a reading of the words, not a list in the circular. */
export const ALCOHOL_JOBS = ['bartender', 'waiter', 'cashier', 'store_keeper', 'supervisor'] as const

/** Under-21s may not sell, serve or handle alcohol. */
export const ALCOHOL_SERVICE_AGE = {
  age: 21,
  validFrom: '2021-01-01',
  source: 'Abu Dhabi DCT Circular 3/2021 (docs/research/02, L10)',
  confidence: 'official',
} as const

export const OUTDOOR_MIDDAY_BAN = {
  /** Month and day. */
  from: '06-15',
  to: '09-15',
  start: '12:30',
  end: '15:00',
  validFrom: '2005-01-01',
  source: 'MOHRE midday break (docs/research/02, L5)',
  confidence: 'reported',
} as const

/** What the ministry does when wages stay under the share, so many days after the due date. */
export const WAGE_STAGES = [
  { day: 2, code: 'alerts', uncertain: false },
  { day: 5, code: 'permits', uncertain: false },
  { day: 11, code: 'fine', uncertain: false },
  { day: 16, code: 'dispute', uncertain: true },
  // Secondary sources put attachment, travel ban and prosecution here, not at day 16: check Annex 1.
  { day: 21, code: 'attachment', uncertain: true },
] as const
export type WageStage = (typeof WAGE_STAGES)[number]

/** Whether a rider may be made to be out at this moment: 15 June to 15 September, 12:30 to 15:00 UAE time. */
export function inMiddayBan(at: Date): boolean {
  const local = new Date(at.getTime() + UAE_OFFSET_MINUTES * 60_000).toISOString()
  const day = local.slice(5, 10)
  const time = local.slice(11, 16)
  const ban = OUTDOOR_MIDDAY_BAN
  return day >= ban.from && day <= ban.to && time >= ban.start && time < ban.end
}

export interface WageDueRules extends Dated {
  /** Day of the following month by which wages are due. */
  dueDay: number
  /** Share of the wages that must be transferred to count as paid. */
  compliantBp: BasisPoints
}

export const WAGE_DUE_RULES: readonly WageDueRules[] = [
  {
    validFrom: '2026-06-01',
    source: 'Ministerial Resolution 340/2026 (docs/research/02, 1.4)',
    confidence: 'official',
    dueDay: 1,
    compliantBp: 8_500,
  },
]

export interface EmiratiRules extends Dated {
  minimumWageFils: Fils
  /** 50 or more staff: share of skilled jobs held by Emiratis. */
  largeFrom: number
  largeShareBp: BasisPoints
  largeShortfallFilsPerMonth: Fils
  /** 20 to 49 staff in listed sectors. */
  smallFrom: number
  smallEmiratis: number
  /** What a year that was missed costs, by the year missed (MR 455/2023). */
  smallMissedFils: Readonly<Record<string, Fils>>
  /** The share for 50 or more staff by year: two points more each year (docs/research/02, L3). */
  largeShareBpByYear: Readonly<Record<string, BasisPoints>>
}

export const EMIRATI_RULES: readonly EmiratiRules[] = [
  {
    validFrom: '2026-01-01',
    source: 'MOHRE and u.ae (docs/research/02, L2 to L4). The 2027 target was not published',
    confidence: 'official',
    minimumWageFils: 600_000,
    largeFrom: 50,
    largeShareBp: 1_000,
    largeShortfallFilsPerMonth: 1_000_000,
    smallFrom: 20,
    smallEmiratis: 2,
    smallMissedFils: { '2024': 9_600_000, '2025': 10_800_000 },
    largeShareBpByYear: { '2022': 200, '2023': 400, '2024': 600, '2025': 800, '2026': 1_000 },
  },
]

export const labourRules = (day: string): LabourRules =>
  inForce(LABOUR_RULES, day) ?? (LABOUR_RULES[0] as LabourRules)
export const deductionLimits = (day: string): DeductionLimits =>
  inForce(DEDUCTION_LIMITS, day) ?? (DEDUCTION_LIMITS[0] as DeductionLimits)
export const wageDueRules = (day: string): WageDueRules =>
  inForce(WAGE_DUE_RULES, day) ?? (WAGE_DUE_RULES[0] as WageDueRules)
export const emiratiRules = (day: string): EmiratiRules =>
  inForce(EMIRATI_RULES, day) ?? (EMIRATI_RULES[0] as EmiratiRules)
