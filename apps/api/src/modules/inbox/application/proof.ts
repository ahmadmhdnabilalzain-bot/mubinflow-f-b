import type { Ctx } from '../../../platform/context.ts'

/** When the branch's account last got a message out, if it has since that time. */
export async function lastMessageSent(
  ctx: Ctx,
  channel: 'whatsapp' | 'sms',
  since: string,
): Promise<string | null> {
  const row = await ctx.tx
    .selectFrom('inbox.message')
    .select('at')
    .where('branchId', '=', ctx.branch)
    .where('channel', '=', channel)
    .where('direction', '=', 'out')
    .where('status', 'in', ['sent', 'delivered', 'read'])
    .where('at', '>=', since)
    .orderBy('at', 'desc')
    .limit(1)
    .executeTakeFirst()
  return row?.at ?? null
}
