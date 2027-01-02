import type { Allergen, EventPayload } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'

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
