import type { TicketSale, TicketTierInput } from '@mubinflow/contracts'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { onlinePaymentsOn } from '../../payments/index.ts'
import { eventRow, readSettings } from './shared.ts'

/* What the staff set: the kinds of ticket of a night, their places, and whether guests may buy them online. */

export const tiersOf = (ctx: Ctx, eventId: string) =>
  ctx.tx
    .selectFrom('nightlife.ticketTier')
    .select(['id', 'eventId', 'name', 'nameAr', 'priceFils', 'places'])
    .where('eventId', '=', eventId)
    .orderBy('position')
    .execute()

/** People of each kind who hold a ticket or are paying for one. */
export async function takenByTier(ctx: Ctx, eventId: string): Promise<Map<string, number>> {
  const rows = await ctx.tx
    .selectFrom('nightlife.listEntry')
    .select(['tierId', 'plusOnes'])
    .where('eventId', '=', eventId)
    .where('kind', '=', 'ticket')
    .where('status', '=', 'listed')
    .execute()
  const taken = new Map<string, number>()
  for (const row of rows) {
    const key = row.tierId ?? ''
    taken.set(key, (taken.get(key) ?? 0) + 1 + row.plusOnes)
  }
  return taken
}

export const takenInAll = (taken: ReadonlyMap<string, number>): number =>
  [...taken.values()].reduce((sum, n) => sum + n, 0)

export async function ticketSale(ctx: Ctx, eventId: string): Promise<TicketSale> {
  const event = await eventRow(ctx, eventId)
  const taken = await takenByTier(ctx, eventId)
  return {
    online: event.online,
    tiers: (await tiersOf(ctx, eventId)).map(({ eventId: _, ...tier }) => ({
      ...tier,
      priceFils: Number(tier.priceFils),
      taken: taken.get(tier.id) ?? 0,
    })),
    url: `${ctx.services.guestUrl()}/tickets/${ctx.branch}`,
    payable: await onlinePaymentsOn(ctx),
  }
}

export async function saveTicketSale(
  ctx: Ctx,
  eventId: string,
  input: { online: boolean; tiers: z.output<typeof TicketTierInput>[] },
): Promise<void> {
  const event = await eventRow(ctx, eventId, true)
  await ctx.lock(`nightlife.tickets:${eventId}`)
  if (input.online) {
    if (!event.ticketed) throw invalid('not_ticketed', 'This night sells no tickets')
    if (input.tiers.length === 0) throw invalid('tier_needed', 'Add a kind of ticket first')
    if (!(await onlinePaymentsOn(ctx))) {
      throw invalid('online_payments_off', 'Online payment is not set up')
    }
    if (!(await readSettings(ctx)).entryItemId) {
      throw invalid('no_entry_item', 'Choose the menu item for entry charges first')
    }
  }
  const taken = await takenByTier(ctx, eventId)
  const kept = new Set(input.tiers.map((t) => t.id))
  for (const tier of await tiersOf(ctx, eventId)) {
    if (kept.has(tier.id)) continue
    if (taken.get(tier.id)) {
      throw conflict('tier_sold', 'Tickets of this kind have been sold, so it stays')
    }
    await ctx.tx.deleteFrom('nightlife.ticketTier').where('id', '=', tier.id).execute()
  }
  for (const [position, tier] of input.tiers.entries()) {
    const values = {
      name: tier.name,
      nameAr: tier.nameAr || null,
      priceFils: tier.priceFils,
      places: tier.places,
      position,
    }
    const row = await ctx.tx
      .insertInto('nightlife.ticketTier')
      .values({ id: tier.id, companyId: ctx.companyId, branchId: ctx.branch, eventId, ...values })
      .onConflict((c) =>
        c.column('id').doUpdateSet(values).where('nightlife.ticketTier.eventId', '=', eventId),
      )
      .returning('id')
      .executeTakeFirst()
    // The id belongs to another night.
    if (!row) throw notFound('Ticket')
  }
  await ctx.tx
    .updateTable('nightlife.event')
    .set({ online: input.online })
    .where('id', '=', eventId)
    .execute()
  await ctx.audit('nightlife.ticket_sale_saved', {
    entity: 'event',
    entityId: eventId,
    details: { name: event.name, online: input.online, tiers: input.tiers.length },
  })
  await ctx.live('nightlife', { id: eventId })
}
