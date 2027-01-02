import type { Order } from '@mubinflow/contracts'

/** What a discount on this one line takes off it, without any share of a discount on the whole order. */
export function ownDiscountFils(view: Order, lineId: string): number {
  const line = view.lines.find((l) => l.id === lineId)
  const rule = view.discounts.find((d) => d.lineId === lineId)
  if (!line || !rule) return 0
  if (rule.kind === 'free') return line.grossFils
  if (rule.kind === 'percent') return Math.round((line.grossFils * Math.min(rule.value, 10_000)) / 10_000)
  return Math.min(rule.value, line.grossFils)
}
