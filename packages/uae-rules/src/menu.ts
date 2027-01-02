import type { Emirate, VenueType } from '@mubinflow/contracts'
import type { Dated } from './rule.ts'
import { SERVING } from './safety.ts'

/** What a menu must show or keep to. Details: docs/research/02, section 3.1, and docs/research/01, section 4. */
export type MenuRequirement =
  | 'arabic_names'
  | 'allergens_marked'
  | 'calories'
  | 'calorie_evidence'
  | 'no_alcohol'
  | 'pork_apart'
  | 'healthy_option'
  | 'single_drinks'

export interface MenuRule extends Dated {
  requirement: MenuRequirement
  emirates: readonly Emirate[]
  /** Only for outlets licensed by the tourism department, such as most inside a hotel. */
  tourismOnly?: boolean
  /** true: a menu cannot be published without it. false: the owner is warned. */
  blocks: boolean
}

const EVERYWHERE: readonly Emirate[] = ['AUH', 'DXB', 'SHJ', 'AJM', 'UAQ', 'RAK', 'FUJ']

export const MENU_RULES: readonly MenuRule[] = [
  {
    requirement: 'arabic_names',
    emirates: EVERYWHERE,
    blocks: true,
    validFrom: '2023-10-14',
    source:
      'Cabinet Resolution 66/2023 (Arabic on receipts); Dubai Food Code (printed menus in both languages)',
    confidence: 'reported',
  },
  {
    // Guests are never shown a dish whose allergens nobody has checked.
    requirement: 'allergens_marked',
    emirates: EVERYWHERE,
    blocks: true,
    validFrom: '2013-01-01',
    source: 'Dubai Municipality Food Code: allergens and non-halal ingredients clearly identified',
    confidence: 'official',
  },
  {
    requirement: 'calories',
    emirates: ['AUH'],
    blocks: true,
    validFrom: '2027-06-01',
    source: 'Abu Dhabi menu labelling policy, Abu Dhabi Media Office',
    confidence: 'official',
  },
  {
    // Calories are voluntary in Dubai, but a figure that is shown needs its evidence kept.
    requirement: 'calorie_evidence',
    emirates: ['DXB'],
    blocks: false,
    validFrom: '2020-11-01',
    source: 'Dubai Municipality calorie labelling guide, November 2020 (research 02, §3.1 M7)',
    confidence: 'official',
  },
  {
    // No free drinks, no several drinks for one price, no "all you can drink".
    requirement: 'single_drinks',
    emirates: ['AUH'],
    blocks: true,
    validFrom: '2021-01-01',
    source: 'DCT Abu Dhabi Circular 3/2021 (research 02, §9 A4); still in force not confirmed',
    confidence: 'reported',
  },
  {
    requirement: 'no_alcohol',
    emirates: ['SHJ'],
    blocks: true,
    validFrom: '2000-01-01',
    source: 'Alcohol is prohibited in Sharjah; no official text seen',
    confidence: 'reported',
  },
  {
    requirement: 'pork_apart',
    emirates: ['DXB'],
    blocks: false,
    validFrom: '2013-01-01',
    source: 'Dubai Food Code: non-halal dishes flagged and not mixed with other dishes',
    confidence: 'official',
  },
  {
    requirement: 'healthy_option',
    emirates: ['AUH'],
    tourismOnly: true,
    blocks: false,
    validFrom: '2026-10-01',
    source: 'DCT Abu Dhabi Circular 7/2026, read from press',
    confidence: 'reported',
  },
]

/** Of the dishes for children, at least this share are healthy options. DCT Circular 7/2026, read from press. */
export const HEALTHY_CHILD_SHARE = 0.5

/** Outlets open for less than this need not show calories yet. Abu Dhabi menu labelling policy. */
export const CALORIE_EXEMPT_MONTHS = 6
/** The tools Abu Dhabi approves are named in its policy. Only SEHHI was found by name in the research. */
export const CALORIE_METHODS = ['sehhi', 'laboratory', 'food_database', 'software', 'other'] as const

const monthsAfter = (day: string, months: number) => {
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCMonth(date.getUTCMonth() + months)
  return date.toISOString().slice(0, 10)
}

/** The rules in force on a day for one branch. */
export function menuRules(
  /** tourismLicensed: the branch's own answer. Left out: taken to be so when it is inside a hotel. */
  branch: {
    emirate: Emirate
    insideHotel: boolean
    tourismLicensed?: boolean | undefined
    openedOn?: string | null | undefined
  },
  day: string,
): readonly MenuRule[] {
  return MENU_RULES.filter(
    (r) =>
      r.emirates.includes(branch.emirate) &&
      !(
        r.requirement === 'calories' &&
        branch.openedOn &&
        day < monthsAfter(branch.openedOn, CALORIE_EXEMPT_MONTHS)
      ) &&
      (!r.tourismOnly || (branch.tourismLicensed ?? branch.insideHotel)) &&
      r.validFrom <= day &&
      (!r.validTo || r.validTo >= day),
  )
}

/** The day a requirement starts in an emirate, when it is still to come. For warning ahead of time. */
export function startsLater(requirement: MenuRequirement, emirate: Emirate, day: string): string | undefined {
  return MENU_RULES.find(
    (r) => r.requirement === requirement && r.emirates.includes(emirate) && r.validFrom > day,
  )?.validFrom
}

/** Daily energy figures a menu with calories has to quote. Dubai Municipality calorie guide, November 2020. */
export const DAILY_KCAL = { adult: 2000, child: 1500 } as const

/** Youngest age to be served alcohol. RAK is reported as 18 since 2026: see SERVING for why it stays 21. */
export const alcoholMinAge = (_emirate: Emirate): number => SERVING.alcohol.minAge

/**
 * Whether a branch may sell pork. Dubai only: a stand-alone restaurant or café cannot at all, others need the
 * Dubai Municipality non-halal permit. Research 02 §2.1.
 */
export const PORK_RULE = {
  emirates: ['DXB'] as readonly Emirate[],
  standAloneTypes: ['restaurant', 'cafe'] as readonly VenueType[],
  validFrom: '2013-01-01',
  source: 'Dubai Municipality non-halal permit (research 02, §2.1)',
  confidence: 'official' as const,
}

export type PorkStatus = 'allowed' | 'stand_alone' | 'no_permit'

export function porkStatus(
  branch: { emirate: Emirate; insideHotel: boolean; venueTypes: readonly VenueType[] },
  permitValid: boolean,
): PorkStatus {
  if (!PORK_RULE.emirates.includes(branch.emirate)) return 'allowed'
  if (!branch.insideHotel && branch.venueTypes.some((v) => PORK_RULE.standAloneTypes.includes(v))) {
    return 'stand_alone'
  }
  return permitValid ? 'allowed' : 'no_permit'
}

/** Whether an offer gives alcoholic drinks away, or several for one price. */
export function isDrinkOffer(offer: {
  /** Which of the things bought and got are alcoholic. */
  buysAlcohol: boolean
  getsAlcohol: boolean
  percentOff: number
  amountOff: number | null
}): boolean {
  if (!offer.getsAlcohol) return false
  return offer.buysAlcohol || (offer.amountOff === null && offer.percentOff >= 10_000)
}
