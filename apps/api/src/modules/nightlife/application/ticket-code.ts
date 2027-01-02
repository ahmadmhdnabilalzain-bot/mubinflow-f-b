import type { Ctx } from '../../../platform/context.ts'
import { notFound } from '../../../platform/errors.ts'

/** What a ticket shows at the door. Worked out from the ticket, so nothing that opens the door is stored. */
export async function ticketCode(ctx: Ctx, entryId: string): Promise<string> {
  const hash = await ctx.keyedHash(`nightlife.ticket:${entryId}`)
  return `T${hash.slice(0, 10)}`.toUpperCase()
}

export async function findTicket(ctx: Ctx, eventId: string, code: string): Promise<{ entryId: string }> {
  const rows = await ctx.tx
    .selectFrom('nightlife.listEntry')
    .select('id')
    .where('eventId', '=', eventId)
    .where('branchId', '=', ctx.branch)
    .where('kind', '=', 'ticket')
    .execute()
  const wanted = code.toUpperCase()
  for (const row of rows) {
    if ((await ticketCode(ctx, row.id)) === wanted) return { entryId: row.id }
  }
  throw notFound('Ticket')
}
