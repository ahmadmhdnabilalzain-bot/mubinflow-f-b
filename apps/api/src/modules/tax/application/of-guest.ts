import type { Ctx } from '../../../platform/context.ts'

/** What guests were invoiced, in every branch, newest first. */
export async function invoicesOfGuests(ctx: Ctx, guestIds: string[], limit: number) {
  const rows = await ctx.tx
    .selectFrom('tax.invoice')
    .select(['id', 'number', 'issuedAt', 'totalFils'])
    .where('guestId', 'in', guestIds)
    .orderBy('issuedAt', 'desc')
    .limit(limit)
    .execute()
  return rows.map((r) => ({ ...r, issuedAt: new Date(r.issuedAt).toISOString() }))
}
