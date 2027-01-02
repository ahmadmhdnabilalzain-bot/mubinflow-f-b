import type { EventPayload } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { stableId } from './ids.ts'

/** Writes down when a dish went off sale and when it came back. */
export async function noteAvailability(
  ctx: Ctx,
  event: EventPayload<'catalog.availability_changed'>,
  meta: { id: string; occurredAt: string },
) {
  if (!event.menuItemId) return
  await ctx.lock(`insights.outage:${ctx.branch}:${event.menuItemId}`)
  const open = ctx.tx
    .selectFrom('insights.outage')
    .select('id')
    .where('branchId', '=', ctx.branch)
    .where('menuItemId', '=', event.menuItemId)
    .where('toAt', 'is', null)
  if (event.soldOut) {
    if (await open.executeTakeFirst()) return
    await ctx.tx
      .insertInto('insights.outage')
      .values({
        id: stableId(ctx.companyId, 'outage', meta.id),
        companyId: ctx.companyId,
        branchId: ctx.branch,
        menuItemId: event.menuItemId,
        fromAt: meta.occurredAt,
        toAt: null,
      })
      .onConflict((c) => c.doNothing())
      .execute()
    return
  }
  await ctx.tx
    .updateTable('insights.outage')
    .set({ toAt: meta.occurredAt })
    .where('branchId', '=', ctx.branch)
    .where('menuItemId', '=', event.menuItemId)
    .where('toAt', 'is', null)
    // A "back" heard a second time must not end a later outage.
    .where('fromAt', '<=', meta.occurredAt)
    .execute()
}
