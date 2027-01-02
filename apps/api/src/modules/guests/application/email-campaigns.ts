import { sql } from 'kysely'
import { SYSTEM_ACTOR } from '../../../platform/actor.ts'
import { withSystem } from '../../../platform/db.ts'
import { runAs } from '../../../platform/http.ts'
import { openMail } from '../../../platform/mail/account.ts'
import { followsCloud } from '../../../platform/responsibility.ts'
import type { Services } from '../../../platform/services.ts'
import { getCompany } from '../../identity/index.ts'
import { dueMessages } from './campaigns.ts'

/*
 * Campaign email leaves through the company's own mail account. A message is marked "sending" before it goes out,
 * outside any transaction, so that a slow mail service holds nothing and no message is sent twice.
 */

const STALE_MS = 10 * 60_000

/** Takes one message to send, with the way to send it. Null when there is nothing or nowhere to send it. */
async function claim(services: Services, companyId: string) {
  return runAs(services, { companyId, actor: SYSTEM_ACTOR }, async (ctx) => {
    const mail = await openMail(ctx)
    if (!mail) return null
    await ctx.lock('guests.campaign_email')
    // Consent, opening hours and blocking are looked at again here.
    const [due] = await dueMessages(ctx, 1, 'email')
    if (!due) return null
    await ctx.tx
      .updateTable('guests.campaignMessage')
      .set({ status: 'sending', claimedAt: ctx.now.toISOString() })
      .where('id', '=', due.messageId)
      .execute()
    return { due, mail, company: (await getCompany(ctx)).name }
  })
}

const finish = (services: Services, companyId: string, messageId: string, result: 'sent' | 'failed') =>
  runAs(services, { companyId, actor: SYSTEM_ACTOR }, async (ctx) => {
    await ctx.tx
      .updateTable('guests.campaignMessage')
      .set({ status: result, sentAt: result === 'sent' ? ctx.now.toISOString() : null })
      .where('id', '=', messageId)
      .where('status', '=', 'sending')
      .execute()
    await ctx.live('guests', { branchId: null })
  })

/** Sends the campaign email that waits, on the one server that sends: the cloud, or a venue that has none. */
export async function deliverCampaignEmails(services: Services, most = 200): Promise<void> {
  if (await followsCloud(services)) return
  const now = services.clock.now()
  const waiting = await withSystem(services.db, async (tx) => {
    // The server stopped while sending: whether it left is not known, and it is not sent again.
    await tx
      .updateTable('guests.campaignMessage')
      .set({ status: 'failed' })
      .where('status', '=', 'sending')
      .where('claimedAt', '<', new Date(now.getTime() - STALE_MS).toISOString())
      .execute()
    return tx
      .selectFrom('guests.campaignMessage')
      .select(sql<string>`distinct company_id`.as('companyId'))
      .where('channel', '=', 'email')
      .where('status', '=', 'pending')
      .where('dueAt', '<=', now.toISOString())
      .execute()
  })
  for (const { companyId } of waiting) {
    for (let i = 0; i < most; i++) {
      const claimed = await claim(services, companyId)
      if (!claimed) break
      const { due, mail, company } = claimed
      let result: 'sent' | 'failed' = 'sent'
      try {
        await mail.sender.send({
          to: due.to,
          from: mail.from,
          fromName: mail.fromName,
          subject: company,
          text: due.text,
        })
      } catch (error) {
        services.log.warn({ err: error, message: due.messageId }, 'A campaign email could not be sent')
        result = 'failed'
      }
      await finish(services, companyId, due.messageId, result)
    }
  }
}

export function startCampaignEmails(services: Services, everyMs = 30_000): () => Promise<void> {
  let running = true
  let timer: NodeJS.Timeout | undefined
  let current: Promise<void> = Promise.resolve()
  const round = () => {
    current = deliverCampaignEmails(services)
      .catch((error) => services.log.error({ err: error }, 'Campaign email could not be sent'))
      .then(() => {
        if (running) timer = setTimeout(round, everyMs)
      })
  }
  timer = setTimeout(round, everyMs)
  return async () => {
    running = false
    if (timer) clearTimeout(timer)
    await current
  }
}
