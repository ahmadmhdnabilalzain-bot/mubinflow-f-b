import type { OrderLine } from '@mubinflow/contracts'

/** The dishes whose price in the new lines differs from what the table was last charged for them. */
export function repricedLines(before: readonly OrderLine[], after: readonly OrderLine[]) {
  const seen = new Set(before.map((l) => l.id))
  const last = new Map(before.filter((l) => l.sentAt).map((l) => [l.menuItemId, l.unitPriceFils]))
  return after.flatMap((l) => {
    const wasFils = last.get(l.menuItemId)
    return seen.has(l.id) || wasFils === undefined || wasFils === l.unitPriceFils
      ? []
      : [{ name: l.name, nameAr: l.nameAr, wasFils, nowFils: l.unitPriceFils }]
  })
}
