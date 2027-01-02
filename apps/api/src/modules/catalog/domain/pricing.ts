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

export function ruledPrice(price: Fils, rule: Pick<PriceRule, 'kind' | 'value'>): Fils {
  if (rule.kind === 'fixed') return rule.value
  if (rule.kind === 'amount_off') return Math.max(0, price - rule.value)
  const part = applyRate(price, rule.value)
  return rule.kind === 'percent_off' ? price - part : price + part
}

type Priced = {
  id: string
  type: ItemType
  priceFils: Fils
  sectionIds: readonly string[]
  noDiscounts?: boolean
}

/**
 * A dish that takes no discounts is not covered by anything that would lower its price. A price of a branch's or an
 * area's own, which runs all the time for everybody, is that place's price and not a discount.
 */
const discounts = (rule: PriceRule, price: Fils) =>
  ruledPrice(price, rule) < price &&
  !(rule.kind === 'fixed' && rule.schedule === null && !rule.guestTags.length)

const covers = (rule: PriceRule, item: Priced) =>
  !rule.excludeItemIds?.includes(item.id) &&
  !(item.noDiscounts && discounts(rule, item.priceFils)) &&
  (rule.itemIds.includes(item.id) ||
    rule.itemTypes.includes(item.type) ||
    rule.sectionIds.some((s) => item.sectionIds.includes(s)))

const first = <T extends { rule: PriceRule; priceFils: Fils }>(found: T[]) =>
  found.sort((a, b) => b.rule.priority - a.rule.priority || a.priceFils - b.priceFils)[0]

/**
 * What the dish costs in this place when no offer runs: the usual price, or the standing price of the branch, channel
 * or area. A group's discount is not part of it, so that no two discounts ever add up.
 */
export function standingPrice(item: Priced, rules: readonly PriceRule[], where: Omit<Selling, 'at'>): Fils {
  const found = rules
    .filter(
      (r) =>
        r.schedule === null &&
        r.guestTags.length === 0 &&
        appliesHere(r, { ...where, at: new Date(0) }) &&
        appliesToOrder(r, { ...where, at: new Date(0) }) &&
        covers(r, item),
    )
    .map((rule) => ({ rule, priceFils: ruledPrice(item.priceFils, rule) }))
  return first(found)?.priceFils ?? item.priceFils
}

/**
 * The price right now. One rule wins: the highest priority, then the lowest price for the guest.
 * A timed offer is counted from the price that holds in that place without it. Discounts never add up, so two
 * promotions can never make an item free by accident.
 */
export function priceNow(
  item: Priced,
  rules: readonly PriceRule[],
  where: Selling,
): { priceFils: Fils; rule: PriceRule | null } {
  const base = standingPrice(item, rules, where)
  const matching = rules
    .filter((r) => appliesHere(r, where) && appliesToOrder(r, where) && covers(r, item))
    .map((rule) => ({ rule, priceFils: ruledPrice(rule.schedule ? base : item.priceFils, rule) }))
  return first(matching) ?? { priceFils: item.priceFils, rule: null }
}
