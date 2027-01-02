/** What staff see of a treat. Kept apart, so that booking money need not know the rest of it. */
import type { TreatItem } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'

/** Four letters and figures that staff read off the friend's phone and find on the till. */
export const treatCode = async (ctx: Ctx, id: string): Promise<string> =>
  (await ctx.keyedHash(`payments.treat_code:${id}`)).slice(0, 4).toUpperCase()

/** What the till shows beside a treat's money. Null for any other reference. */
export async function treatDetail(ctx: Ctx, referenceId: string): Promise<string | null> {
  const row = await ctx.tx
    .selectFrom('payments.treat')
    .select(['id', 'friendName', 'items'])
    .where('id', '=', referenceId)
    .executeTakeFirst()
  if (!row) return null
  const items = row.items as unknown as TreatItem[]
  const what = items.map((i) => (i.qty > 1 ? `${i.qty} × ${i.name}` : i.name)).join(', ')
  return `Treat ${await treatCode(ctx, row.id)} · ${row.friendName} · ${what}`
}
