/** Price of a quantity. A weighed thing is priced per kilo and its quantity is grams x 1000. */
export const lineAmount = (priceFils: number, qty: number, byWeight: boolean): number =>
  Math.round((priceFils * qty) / (byWeight ? 1_000_000 : 1_000))

export interface Wanted {
  orderNumber: number
  note: string | null
  /** Ordered by phone or web: named on the list even without a wish. */
  online?: boolean
  lines: readonly {
    menuItemId: string
    name: string
    nameAr: string | null
    qty: number
    byWeight: boolean
  }[]
}

/** Everything to make for a day, one row per thing, with the notes of the orders that have them. */
export function productionList(orders: readonly Wanted[]) {
  const rows = new Map<
    string,
    {
      menuItemId: string
      name: string
      nameAr: string | null
      qty: number
      byWeight: boolean
      notes: { orderNumber: number; note: string; online: boolean }[]
    }
  >()
  for (const order of orders) {
    const seen = new Set<string>()
    for (const line of order.lines) {
      const { menuItemId, name, nameAr, byWeight } = line
      const row = rows.get(menuItemId) ?? { menuItemId, name, nameAr, qty: 0, byWeight, notes: [] }
      row.qty += line.qty
      if ((order.note || order.online) && !seen.has(menuItemId)) {
        row.notes.push({
          orderNumber: order.orderNumber,
          note: order.note ?? '',
          online: order.online ?? false,
        })
        seen.add(menuItemId)
      }
      rows.set(menuItemId, row)
    }
  }
  return [...rows.values()].sort((a, b) => a.name.localeCompare(b.name))
}
