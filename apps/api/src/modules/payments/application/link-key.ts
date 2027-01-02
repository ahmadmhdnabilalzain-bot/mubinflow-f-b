import type { Ctx } from '../../../platform/context.ts'

/**
 * The public addresses of a payment carry a key beside its number. Numbers are seen by staff and written in logs;
 * behind these addresses are the guest's private links.
 */
export const linkKey = async (ctx: Ctx, attemptId: string): Promise<string> =>
  (await ctx.keyedHash(`payments.link:${attemptId}`)).replace(/[^0-9a-z]/gi, '').slice(0, 32)
