import type { Emirate } from '@mubinflow/contracts'
import { type Dated, inForce } from './rule.ts'

/** Single-use things that may no longer be supplied. Details: docs/research/02, single-use plastics. */
export interface PlasticRule extends Dated {
  item:
    | 'bag'
    | 'cup'
    | 'lid'
    | 'cutlery'
    | 'plate'
    | 'straw'
    | 'stirrer'
    | 'foam_box'
    | 'container'
    | 'table_cover'
    | 'cotton_bud'
    | 'chopsticks'
    | 'paper_bag'
  /** Banned only when thinner than this. Left out: banned whatever its thickness. */
  underMicrons?: number
  /** Left out: everywhere in the UAE. */
  emirate?: Emirate
}

const FEDERAL_2024 = {
  validFrom: '2024-01-01',
  source: 'Ministerial Decision 380/2022',
  confidence: 'official',
} as const
const FEDERAL_2026 = {
  validFrom: '2026-01-01',
  source: 'Ministerial Decision 380/2022, second phase',
  confidence: 'official',
} as const
const DUBAI_2025 = {
  validFrom: '2025-01-01',
  source: 'Dubai Executive Council Resolution 124/2023',
  confidence: 'official',
  emirate: 'DXB',
} as const

export const PLASTIC_RULES: readonly PlasticRule[] = [
  { item: 'bag', ...FEDERAL_2024 },
  ...(['cup', 'lid', 'cutlery', 'chopsticks', 'plate', 'straw', 'stirrer', 'foam_box'] as const).map(
    (item) => ({
      item,
      ...FEDERAL_2026,
    }),
  ),
  // Dubai banned foam cups and boxes, straws and stirrers a year before the rest of the country.
  ...(['stirrer', 'table_cover', 'foam_box', 'straw', 'cotton_bud'] as const).map((item) => ({
    item,
    ...DUBAI_2025,
  })),
  { item: 'container', ...DUBAI_2025, validFrom: '2026-01-01' },
  // Any bag under 50 microns, paper included.
  { item: 'paper_bag', underMicrons: 50, ...FEDERAL_2026 },
  // Dubai: all single-use bags under 57 microns.
  { item: 'paper_bag', underMicrons: 57, ...DUBAI_2025, validFrom: '2024-06-01' },
]

/**
 * The ban that applies to this item on this day, if any. Recycled items made in the UAE are exempt. A bag
 * banned for being thin is also named when its thickness is not written down, so that somebody looks.
 */
export function plasticBan(
  item: PlasticRule['item'],
  emirate: Emirate,
  day: string,
  thicknessMicrons?: number | null,
): PlasticRule | undefined {
  const rules = PLASTIC_RULES.filter(
    (r) =>
      r.item === item &&
      (!r.emirate || r.emirate === emirate) &&
      (r.underMicrons === undefined || !thicknessMicrons || thicknessMicrons < r.underMicrons),
  )
  // The strictest thickness first, then the rule that came first.
  return inForce(
    [...rules].sort(
      (a, b) => (b.underMicrons ?? 0) - (a.underMicrons ?? 0) || a.validFrom.localeCompare(b.validFrom),
    ),
    day,
  )
}
