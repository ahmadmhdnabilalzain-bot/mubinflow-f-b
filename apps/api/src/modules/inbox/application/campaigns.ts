import { normalisePhone } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { dueMessages, markMessage } from '../../guests/index.ts'
import { listBranches } from '../../identity/index.ts'
import { templateValue } from '../domain/texts.ts'
import { queueMessage } from './outbox.ts'
import { connectedChannels } from './settings.ts'
import { isOnDoNotCall, textOf } from './texts.ts'
import { ensureThread } from './threads.ts'

/**
 * Puts campaign messages whose time has come into the outbox. Guests decides who and when; this checks the do-not-call
 * list and picks the branch whose number sends it.
 */
export async function sendCampaigns(ctx: Ctx): Promise<void> {
  const branches = await listBranches(ctx)
  const connected: { id: string; whatsapp: boolean; sms: boolean }[] = []
  for (const branch of branches) {
    const channels = await connectedChannels(ctx.inBranch(branch.id))
    if (channels.whatsapp || channels.sms) connected.push({ id: branch.id, ...channels })
  }
  // With nothing connected the messages wait, and the marketing screen still offers the list to download.
  if (connected.length === 0) return
  const text = await textOf(ctx, 'campaign')
  for (const due of await dueMessages(ctx)) {
    const phone = due.channel === 'email' ? null : normalisePhone(due.to)
    // Offers for installed apps are sent by guests and are not asked for here.
    const able = connected.filter(
      (b) => (due.channel === 'whatsapp' || due.channel === 'sms') && b[due.channel],
    )
    if (!phone || able.length === 0) {
      await markMessage(ctx, due.messageId, 'failed')
      continue
    }
    const known = await ctx.tx
      .selectFrom('inbox.thread')
      .select('branchId')
      .where('phone', '=', phone)
      .where(
        'branchId',
        'in',
        able.map((b) => b.id),
      )
      .orderBy('updatedAt', 'desc')
      .limit(1)
      .executeTakeFirst()
    const branch = ctx.inBranch(known?.branchId ?? (able[0] as { id: string }).id)
    const threadId = await ensureThread(branch, phone, { guestId: due.guestId })
    const blocked = await isOnDoNotCall(branch, phone)
    await queueMessage(branch, {
      threadId,
      channel: due.channel as 'whatsapp' | 'sms',
      kind: 'campaign',
      body: due.text,
      dedupeKey: `campaign:${due.messageId}`,
      marketing: true,
      campaignMessageId: due.messageId,
      expiresAt: new Date(ctx.now.getTime() + 2 * 3_600_000),
      ...(due.channel === 'whatsapp' && text.whatsappTemplate
        ? {
            extra: {
              template: {
                name: text.whatsappTemplate,
                language: due.language,
                values: [templateValue(due.text)],
              },
            },
          }
        : {}),
      ...(blocked ? { skipped: 'do_not_call' } : {}),
    })
    if (blocked) await markMessage(ctx, due.messageId, 'failed')
  }
}
