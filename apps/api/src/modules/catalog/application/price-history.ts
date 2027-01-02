import type { Channel, ItemType, PriceWhere, WeeklySchedule } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { type PriceRule, ruledPrice, standingPrice } from '../domain/pricing.ts'
import { branchChanges } from './branch-menu.ts'
import { type PriceChange, recordPrices } from './shared.ts'

// An offer or a branch or channel price changes what a guest pays without touching the usual price. It is written into
// the price history dish by dish: what it was, what it is now and where that holds.

export async function loadRules(ctx: Ctx): Promise<PriceRule[]> {
  const rows = await ctx.tx
    .selectFrom('catalog.priceRule')
    .selectAll()
    .where('status', '=', 'active')
    .execute()
  return rows.map((r) => ({
    ...r,
    kind: r.kind as PriceRule['kind'],
    schedule: r.schedule as WeeklySchedule | null,
  }))
}

interface Held {
  itemId: string
  itemName: string
  priceFils: number
  /** What the price is without this rule, in the same place. */
  baseFils: number
  where: PriceWhere
}

/** What one rule makes of each dish it covers, in each branch it names. */
async function effectsOf(
  ctx: Ctx,
  rule: PriceRule,
  others: readonly PriceRule[],
): Promise<Map<string, Held>> {
  const placed = await ctx.tx.selectFrom('catalog.sectionItem').select(['itemId', 'sectionId']).execute()
  const sectionsOf = Map.groupBy(placed, (p) => p.itemId)
  const items = await ctx.tx
    .selectFrom('catalog.item')
    .select(['id', 'name', 'type', 'priceFils'])
    .where('status', '=', 'active')
    .where('soldBy', '!=', 'open')
    .execute()
  const ownIn = new Map<string, Awaited<ReturnType<typeof branchChanges>>>()
  // An offer for every branch is also told for each branch that has its own price for a dish.
  const asked = await ctx.tx
    .selectFrom('catalog.branchItem')
    .select(['branchId', 'itemId', 'priceFils'])
    .execute()
  const priced = new Set(asked.flatMap((a) => (a.priceFils === null ? [] : [`${a.itemId}|${a.branchId}`])))
  const branches = rule.branchIds ?? [...new Set(asked.map((a) => a.branchId))]
  for (const branchId of branches) ownIn.set(branchId, await branchChanges(ctx, branchId))
  const held = new Map<string, Held>()
  for (const item of items) {
    const sectionIds = (sectionsOf.get(item.id) ?? []).map((p) => p.sectionId)
    const covered =
      rule.itemIds.includes(item.id) ||
      rule.itemTypes.includes(item.type) ||
      rule.sectionIds.some((s) => sectionIds.includes(s))
    if (!covered) continue
    const named = rule.branchIds ?? [null, ...branches.filter((b) => priced.has(`${item.id}|${b}`))]
    for (const branchId of named) {
      // A branch with its own price for the dish starts from that one.
      const own = branchId ? ownIn.get(branchId)?.priceOf(item.id, item.priceFils) : undefined
      const here = { ...item, priceFils: own ?? item.priceFils, type: item.type as ItemType, sectionIds }
      const base = standingPrice(here, others, {
        branchId: branchId ?? '',
        channel: (rule.channels.length === 1 ? rule.channels[0] : '') as Channel,
        areaId: rule.areaIds?.length === 1 ? rule.areaIds[0] : undefined,
      })
      // A standing price replaces the usual one. A timed one is counted from what holds in that place.
      const from = rule.schedule ? base : here.priceFils
      held.set(`${item.id}|${branchId}`, {
        itemId: item.id,
        itemName: item.name,
        priceFils: ruledPrice(from, rule),
        baseFils: base,
        where: {
          offer: rule.name,
          branchId,
          channels: rule.channels as Channel[],
          areaIds: rule.areaIds ? [...rule.areaIds] : null,
          guestTags: [...rule.guestTags],
          timed: rule.schedule !== null,
        },
      })
    }
  }
  return held
}

const said = (held: Held, rule: PriceRule) =>
  JSON.stringify([{ ...held.where, offer: null }, rule.schedule, held.priceFils])

/** Writes what changed when a rule was saved or ended. `after` is null when it ended. */
export async function recordRule(
  ctx: Ctx,
  ruleId: string,
  before: PriceRule | null,
  after: PriceRule | null,
): Promise<void> {
  const others = (await loadRules(ctx)).filter((r) => r.id !== ruleId)
  const was = before ? await effectsOf(ctx, before, others) : new Map<string, Held>()
  const is = after ? await effectsOf(ctx, after, others) : new Map<string, Held>()
  const changes: PriceChange[] = []
  for (const key of new Set([...was.keys(), ...is.keys()])) {
    const old = was.get(key)
    const now = is.get(key)
    if (old && now && before && after && said(old, before) === said(now, after)) continue
    const held = (now ?? old) as Held
    const oldFils = old?.priceFils ?? held.baseFils
    const newFils = now?.priceFils ?? held.baseFils
    if (!(old && now) && oldFils === newFils) continue
    changes.push({ itemId: held.itemId, itemName: held.itemName, oldFils, newFils, where: held.where })
  }
  await recordPrices(ctx, 'offer', changes)
}
