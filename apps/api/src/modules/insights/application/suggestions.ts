import type { BodyOf, insightsApi, SuggestedActions } from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import { sql } from 'kysely'
import { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { conflict } from '../../../platform/errors.ts'
import { getItem, setItemStatus, updateItem } from '../../catalog/index.ts'
import { dishCosts } from '../../stock/index.ts'
import { NEEDED_PORTIONS, suggestionFor } from '../domain/suggestions.ts'
import { branchesFor } from './access.ts'
import { tradingDay } from './signals.ts'
import { within } from './totals.ts'

const DAYS = 28
const NEEDED_DAYS = 7
/** A dish somebody decided about is left in peace for this long. */
const QUIET_DAYS = 30
const KEY = 'insights.decided_actions'
/** Dish id to the last day it stays quiet. */
const Decided = z.record(z.string(), z.iso.date())

export async function suggestedActions(ctx: Ctx): Promise<SuggestedActions> {
  const allowed = await branchesFor(ctx, 'stock.view_cost')
  const today = await tradingDay(ctx, allowed[0]?.id as string)
  const scope = { from: addDays(today, -DAYS), to: addDays(today, -1), branchIds: allowed.map((b) => b.id) }
  const sold = await sql<{ item: string; qty: string }>`
    select l.menu_item_id as item, sum(l.qty) as qty
    from insights.sale_line l
    join insights.sale s on s.id = l.sale_id and s.order_id is not null
    where ${within(scope, 'l')} and l.menu_item_id is not null
    group by 1`.execute(ctx.tx)
  const trading = await sql<{ days: string }>`
    select count(distinct s.business_day) as days from insights.sale s
    where ${within(scope, 's')} and s.order_id is not null`.execute(ctx.tx)
  const enough = Number(trading.rows[0]?.days ?? 0) >= NEEDED_DAYS
  const quantities = new Map(sold.rows.map((r) => [r.item, Number(r.qty)]))
  const decided = await ctx.setting(KEY, Decided, {})
  const actions = !enough
    ? []
    : (await dishCosts(ctx)).flatMap((dish) => {
        const quiet = decided[dish.menuItemId]
        // A cost with an ingredient missing is too low to act on, and a price by weight is a scale's business.
        if ((quiet && quiet >= today) || dish.incomplete || !dish.hasRecipe || dish.soldBy !== 'portion')
          return []
        const found = suggestionFor({
          priceFils: dish.priceFils,
          netPriceFils: dish.netPriceFils,
          costFils: dish.costFils,
          targetPriceFils: dish.suggestedPriceFils ?? 0,
          qty: quantities.get(dish.menuItemId) ?? 0,
        })
        return found
          ? [
              {
                ...found,
                menuItemId: dish.menuItemId,
                name: dish.name,
                nameAr: dish.nameAr,
                priceFils: dish.priceFils,
                costFils: dish.costFils,
                qty: quantities.get(dish.menuItemId) ?? 0,
              },
            ]
          : []
      })
  return {
    days: DAYS,
    enough,
    needed: { days: NEEDED_DAYS, portions: NEEDED_PORTIONS },
    actions: actions.sort((a, b) => b.worthFils - a.worthFils),
  }
}

async function settle(ctx: Ctx, menuItemId: string): Promise<void> {
  const today = await tradingDay(ctx, (await branchesFor(ctx, 'stock.view_cost'))[0]?.id as string)
  const decided = await ctx.setting(KEY, Decided, {})
  // Days gone by are dropped, so the list stays as long as the menu at most.
  const still = Object.entries(decided).filter(([, until]) => until >= today)
  await ctx.saveSetting(KEY, { ...Object.fromEntries(still), [menuItemId]: addDays(today, QUIET_DAYS) }, null)
}

/** What was on the screen must still be what the figures say: nobody approves a number that moved. */
async function current(ctx: Ctx, menuItemId: string, kind: string, newPriceFils: number | null) {
  await ctx.lock(KEY)
  const { actions } = await suggestedActions(ctx)
  const found = actions.find((a) => a.menuItemId === menuItemId && a.kind === kind)
  if (!found || found.newPriceFils !== newPriceFils) {
    throw conflict('suggestion_changed', 'The figures changed since you looked. Read the suggestion again')
  }
  return found
}

export async function raisePrice(ctx: Ctx, input: BodyOf<typeof insightsApi.raisePrice>): Promise<void> {
  const found = await current(ctx, input.menuItemId, 'raise_price', input.priceFils)
  const { id, status: _, version: __, placements: ___, ...item } = await getItem(ctx, input.menuItemId)
  await updateItem(ctx, id, { ...item, priceFils: input.priceFils })
  await settle(ctx, id)
  await ctx.audit('insights.price_raised', {
    entity: 'item',
    entityId: id,
    details: { name: found.name, fromFils: found.priceFils, toFils: input.priceFils },
  })
}

export async function takeOff(ctx: Ctx, menuItemId: string): Promise<void> {
  const found = await current(ctx, menuItemId, 'take_off', null)
  await setItemStatus(ctx, menuItemId, 'archived')
  await settle(ctx, menuItemId)
  await ctx.audit('insights.dish_taken_off', {
    entity: 'item',
    entityId: menuItemId,
    details: { name: found.name },
  })
}

export async function dismiss(ctx: Ctx, menuItemId: string): Promise<void> {
  await ctx.lock(KEY)
  await settle(ctx, menuItemId)
}
