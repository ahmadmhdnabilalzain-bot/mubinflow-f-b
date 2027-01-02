/** What could be used instead of something that cannot be had. Pure. */

export interface Candidate {
  id: string
  name: string
  category: string
  baseUnit: string
  /** The kitchen has agreed it as a stand-in. */
  agreed: boolean
  /** Usable stock in this branch. */
  onHandQty: number
  /** How many allergens it would add to the dishes it goes into. */
  adds: number
}

/** Measured the same way, and of the same kind or agreed by the kitchen. */
export const canStandIn = (
  missing: Pick<Candidate, 'id' | 'category' | 'baseUnit'>,
  other: Pick<Candidate, 'id' | 'category' | 'baseUnit' | 'agreed'>,
) =>
  other.id !== missing.id &&
  other.baseUnit === missing.baseUnit &&
  (other.agreed || other.category === missing.category)

/** Agreed swaps first, then what is on the shelf, then what adds the fewest allergens. */
export const byUsefulness = (a: Candidate, b: Candidate) =>
  Number(b.agreed) - Number(a.agreed) ||
  Number(b.onHandQty > 0) - Number(a.onHandQty > 0) ||
  a.adds - b.adds ||
  a.name.localeCompare(b.name)
