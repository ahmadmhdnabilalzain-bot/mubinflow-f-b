import type { Allergen, EventPayload } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { branchesRunHere } from '../../../platform/responsibility.ts'
import { bringAllergensUpToDate } from './allergens.ts'
import { warnKitchen } from './kitchen.ts'
import { linesById } from './lines.ts'

/**
 * The kitchen started using something else: dishes that are ordered and not yet made carry its allergens too, so that
 * the ticket shows them and flags a guest's allergy. Nothing is ever taken off a line.
 */
export async function onSubstitutesChanged(
  ctx: Ctx,
  event: EventPayload<'stock.substitutes_changed'>,
): Promise<void> {
  for (const { menuItemId, allergens } of event.added) {
    await sql`
      update ordering.order_line l
      set allergens = (select array_agg(distinct a order by a) from unnest(l.allergens || ${allergens as Allergen[]}::text[]) a)
      where l.branch_id = ${ctx.branch} and not l.allergens @> ${allergens as Allergen[]}::text[]
        and (l.menu_item_id = ${menuItemId} or l.parts::text like ${`%${menuItemId}%`})
        and (l.state in ('draft', 'pending') or (l.state = 'sent' and exists (
          select 1 from ordering.ticket_line tl join ordering.ticket t on t.id = tl.ticket_id
          where tl.line_id = l.id and t.state in ('held', 'new', 'preparing'))))`.execute(ctx.tx)
  }
  if (event.added.length > 0) await ctx.live('ordering')
}

/**
 * The menu now says more about what is in these dishes, because the owner corrected one of them or it came from
 * the other server: what is ordered and not yet made says so too, and printed tickets are told.
 */
export async function onAllergensChanged(ctx: Ctx, itemIds: readonly string[]): Promise<void> {
  if (itemIds.length === 0) return
  for (const branchId of await branchesRunHere(ctx)) {
    const here = ctx.inBranch(branchId)
    const { rows } = await sql<{ id: string }>`
      select l.id from ordering.order_line l
      join ordering.guest_order o on o.id = l.order_id
      where l.branch_id = ${branchId} and o.status = 'open'
        and (l.menu_item_id = any(${[...itemIds]}::uuid[])
          or exists (select 1 from jsonb_array_elements(l.parts) p where p->>'menuItemId' = any(${[...itemIds]}::text[])))
        and (l.state in ('draft', 'pending') or (l.state = 'sent' and exists (
          select 1 from ordering.ticket_line tl join ordering.ticket t on t.id = tl.ticket_id
          where tl.line_id = l.id and t.state in ('held', 'new', 'preparing'))))`.execute(here.tx)
    if (rows.length === 0) continue
    const before = await linesById(
      here,
      rows.map((r) => r.id),
    )
    const now = await bringAllergensUpToDate(here, before)
    const changed = now.filter((line, i) => line.allergens.length > (before[i]?.allergens.length ?? 0))
    for (const orderId of new Set(changed.map((l) => l.orderId))) {
      await warnKitchen(here, orderId)
      await here.live('ordering', { id: orderId })
    }
  }
}
