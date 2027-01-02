/** Currencies a guest can see a price in beside the dirhams. A guide only: nothing is ever charged in them. */
export const GUIDE_CURRENCIES = ['USD', 'EUR', 'GBP', 'SAR', 'INR', 'CNY', 'RUB'] as const
export type GuideCurrency = (typeof GUIDE_CURRENCIES)[number]

/** A rate older than this is no guide any more and is not shown. */
export const GUIDE_RATE_DAYS = 31

/** Fils in another currency, in that currency's units. rateMicros: what one unit is worth in dirhams, in millionths. */
export const guideAmount = (fils: number, rateMicros: number): number => fils / 100 / (rateMicros / 1_000_000)

export const guideRateFresh = (asOf: string, today: string): boolean => {
  const days = (Date.parse(today) - Date.parse(asOf)) / 86_400_000
  return days >= 0 && days <= GUIDE_RATE_DAYS
}
