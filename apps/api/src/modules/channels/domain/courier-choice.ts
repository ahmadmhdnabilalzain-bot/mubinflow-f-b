/** Which of a venue's couriers to call first for one address. */

export type CourierRule = 'cheapest' | 'fastest' | 'preferred'

export interface Offer {
  courierId: string
  feeFils: number
  etaMinutes: number
  /** 1 is asked before 2. */
  priority: number
}

const tidy = (text: string) =>
  text
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/[\s,.-]+/g, ' ')
    .trim()

/** A courier with no areas written goes anywhere; otherwise the address has to name one of them. */
export const serves = (areas: readonly string[], address: string) =>
  areas.length === 0 || areas.some((area) => tidy(area) !== '' && tidy(address).includes(tidy(area)))

const BY: Record<CourierRule, (a: Offer, b: Offer) => number> = {
  cheapest: (a, b) => a.feeFils - b.feeFils || a.etaMinutes - b.etaMinutes || a.priority - b.priority,
  fastest: (a, b) => a.etaMinutes - b.etaMinutes || a.feeFils - b.feeFils || a.priority - b.priority,
  preferred: (a, b) => a.priority - b.priority || a.feeFils - b.feeFils || a.etaMinutes - b.etaMinutes,
}

export const ranked = <T extends Offer>(offers: readonly T[], rule: CourierRule): T[] =>
  offers.toSorted((a, b) => BY[rule](a, b) || a.courierId.localeCompare(b.courierId))
