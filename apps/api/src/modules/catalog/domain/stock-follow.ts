/** What the menu makes of what stock says about one dish or option. Pure. */
export interface Follow {
  enabled: boolean
  reserve: number
  packaging: boolean
}

export interface StockFacts {
  portions: number | null
  portionsPacked: number | null
  freshAt: string | null
  asked: boolean
  agreed: boolean
}

export const portionsLeft = (follow: Follow, facts: StockFacts): number | null =>
  follow.packaging ? facts.portionsPacked : facts.portions

/** Fewer portions than the reserve are left. */
export const isShort = (follow: Follow, facts: StockFacts): boolean => {
  const left = portionsLeft(follow, facts)
  return left !== null && left < follow.reserve
}

/** A person said it is there after the last delivery or count, which is what stock has to go by. */
export const isKept = (haveItSince: string | null, freshAt: string | null): boolean =>
  haveItSince !== null && (freshAt === null || Date.parse(haveItSince) >= Date.parse(freshAt))

export function offByStock(
  follow: Follow,
  facts: StockFacts,
  never: boolean,
  haveItSince: string | null,
): boolean {
  if (!follow.enabled || never || !isShort(follow, facts)) return false
  if (facts.asked && !facts.agreed) return false
  return !isKept(haveItSince, facts.freshAt)
}
