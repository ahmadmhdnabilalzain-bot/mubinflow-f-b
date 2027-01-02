import type { Ctx } from '../../../platform/context.ts'
import { AFTER_VISIT_DAYS, cutoff, daysAgo, privacySettings } from '../../../platform/privacy.ts'

/**
 * What was said in chats and calls goes after the period the owner set, with the names on the conversations. Who
 * asked never to be written to stays on that list: forgetting it would start the messages again.
 */
export async function forgetOldMessages(ctx: Ctx): Promise<void> {
  await ctx.tx
    .updateTable('inbox.booking')
    .set({ allergies: [] })
    .where('branchId', '=', ctx.branch)
    .where('at', '<', daysAgo(ctx.now, AFTER_VISIT_DAYS).toISOString())
    .where((eb) => eb(eb.fn('cardinality', ['allergies']), '>', 0))
    .execute()
  const { messageMonths } = await privacySettings(ctx)
  if (!messageMonths) return
  const before = cutoff(ctx.now, messageMonths).toISOString()
  await ctx.tx
    .updateTable('inbox.booking')
    .set({ name: '—', phone: null })
    .where('branchId', '=', ctx.branch)
    .where('at', '<', before)
    .where('name', '<>', '—')
    .execute()
  const result = await ctx.tx
    .updateTable('inbox.message')
    .set({ body: '', sealedBody: null, recordingUrl: null, extra: '{}' })
    .where('branchId', '=', ctx.branch)
    .where('at', '<', before)
    .where((eb) =>
      eb.or([eb('body', '<>', ''), eb('sealedBody', 'is not', null), eb('recordingUrl', 'is not', null)]),
    )
    .executeTakeFirst()
  await ctx.tx
    .updateTable('inbox.thread')
    .set({ name: null })
    .where('name', 'is not', null)
    .where((eb) =>
      eb.not(
        eb.exists(
          eb
            .selectFrom('inbox.message as m')
            .select('m.id')
            .whereRef('m.threadId', '=', 'inbox.thread.id')
            .where('m.at', '>=', before),
        ),
      ),
    )
    .execute()
  const count = Number(result.numUpdatedRows)
  if (count) await ctx.audit('privacy.messages_forgotten', { details: { count } })
}
