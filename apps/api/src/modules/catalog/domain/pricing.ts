import type { Channel, ItemType, WeeklySchedule } from '@mubinflow/contracts'
import { applyRate, type Fils, isOn } from '@mubinflow/core'

export interface PriceRule {
  id: string
  name: string
  nameAr: string | null
  itemIds: readonly string[]
  sectionIds: readonly string[]
  excludeItemIds?: readonly string[]
  itemTypes: readonly string[]
  branchIds: readonly string[] | null
  channels: readonly string[]
  areaIds: readonly string[] | null
  guestTags: readonly string[]
  schedule: WeeklySchedule | null
  kind: 'fixed' | 'percent_off' | 'amount_off' | 'percent_up'
  value: number
  priority: number
}

export interface Selling {
  branchId: string
  channel: Channel
  at: Date
  /** The floor area the order sits in, if it sits anywhere. */
  areaId?: string | undefined
  /** The groups of the guest the order is for. */
  guestTags?: readonly string[] | undefined
}

const folded = (tag: string) => tag.trim().toLocaleLowerCase()

/** A price for an area or a group needs the order to be there, or the guest to be in it. */
export function appliesToOrder(
  limits: { areaIds: readonly string[] | null; guestTags: readonly string[] },
  where: Selling,
): boolean {
  const groups = new Set((where.guestTags ?? []).map(folded))
  return (
    (!limits.areaIds || (where.areaId !== undefined && limits.areaIds.includes(where.areaId))) &&
    (limits.guestTags.length === 0 || limits.guestTags.some((t) => groups.has(folded(t))))
  )
}

/** Does something limited to branches, channels and times apply here and now? */
export function appliesHere(
  limits: {
    branchIds: readonly string[] | null
    channels: readonly string[]
    schedule: WeeklySchedule | null
  },
  where: Selling,
): boolean {
  return (
    (!limits.branchIds || limits.branchIds.includes(where.branchId)) &&
    (limits.channels.length === 0 || limits.channels.includes(where.channel)) &&
    isOn(limits.schedule, where.at)
  )
}

function changed(price: Fils, rule: PriceRule): Fils {
  if (rule.kind === 'fixed') return rule.value
  if (rule.kind === 'amount_off') return Math.max(0, price - rule.value)
  const part = applyRate(price, rule.value)
  return rule.kind === 'percent_off' ? price - part : price + part
}

/**
 * The price right now. One rule wins: the highest priority, then the lowest price for the guest.
 * Rules never add up, so two promotions can never make an item free by accident.
 */
export function priceNow(
  item: { id: string; type: ItemType; priceFils: Fils; sectionIds: readonly string[] },
  rules: readonly PriceRule[],
  where: Selling,
): { priceFils: Fils; rule: PriceRule | null } {
  const matching = rules
    .filter(
      (r) =>
        appliesHere(r, where) &&
        appliesToOrder(r, where) &&
        !r.excludeItemIds?.includes(item.id) &&
        (r.itemIds.includes(item.id) ||
          r.itemTypes.includes(item.type) ||
          r.sectionIds.some((s) => item.sectionIds.includes(s))),
    )
    .map((rule) => ({ rule, priceFils: changed(item.priceFils, rule) }))
    .sort((a, b) => b.rule.priority - a.rule.priority || a.priceFils - b.priceFils)
  return matching[0] ?? { priceFils: item.priceFils, rule: null }
}
