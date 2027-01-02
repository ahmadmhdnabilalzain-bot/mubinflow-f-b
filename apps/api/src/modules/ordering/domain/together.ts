/** What a till may suggest after a dish, learned from the orders themselves. */

/** Fewer orders than this together say nothing yet. */
const LEAST_ORDERS = 5
/** Of the orders with the first dish, at least this share also had the other. */
const LEAST_SHARE = 0.1
/** That much more often than on any order, or it goes with everything, as water does. */
const LEAST_LIFT = 1.2
const AT_MOST = 3

/** For each dish, the others most often bought with it. Each order is the dishes on it. */
export function boughtTogether(orders: readonly (readonly string[])[]): Record<string, string[]> {
  const had = new Map<string, number>()
  const pairs = new Map<string, Map<string, number>>()
  for (const order of orders) {
    const dishes = [...new Set(order)]
    for (const dish of dishes) {
      had.set(dish, (had.get(dish) ?? 0) + 1)
      const own = pairs.get(dish) ?? new Map<string, number>()
      for (const other of dishes) if (other !== dish) own.set(other, (own.get(other) ?? 0) + 1)
      pairs.set(dish, own)
    }
  }
  const found: Record<string, string[]> = {}
  for (const [dish, own] of pairs) {
    const count = had.get(dish) ?? 0
    const goes = [...own]
      .filter(([other, together]) => {
        const share = together / count
        const usual = (had.get(other) ?? 0) / orders.length
        return together >= LEAST_ORDERS && share >= LEAST_SHARE && share >= usual * LEAST_LIFT
      })
      .sort(([a, x], [b, y]) => y - x || a.localeCompare(b))
      .slice(0, AT_MOST)
      .map(([other]) => other)
    if (goes.length > 0) found[dish] = goes
  }
  return found
}
