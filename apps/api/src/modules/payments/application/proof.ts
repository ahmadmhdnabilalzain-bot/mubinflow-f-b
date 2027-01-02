import type { Ctx } from '../../../platform/context.ts'

/** When the company last took an online payment through this provider, if it has since that time. */
export async function lastOnlinePayment(ctx: Ctx, provider: string, since: string): Promise<string | null> {
  const row = await ctx.tx
    .selectFrom('payments.payment')
    .select('createdAt')
    .where('method', '=', 'online')
    .where('provider', '=', provider)
    .where('createdAt', '>=', since)
    .orderBy('createdAt', 'desc')
    .limit(1)
    .executeTakeFirst()
  return row?.createdAt ?? null
}
