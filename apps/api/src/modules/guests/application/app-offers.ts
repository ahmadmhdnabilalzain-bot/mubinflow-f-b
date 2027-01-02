import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { onDoNotCall } from '../../../platform/do-not-call.ts'
import { sendPush } from '../../../platform/notices/send.ts'
import { getCompany } from '../../identity/index.ts'
import { dueMessages, marketingSettings, markMessage } from './campaigns.ts'
import { recordConsent } from './consent.ts'
import { phonesOf } from './profiles.ts'

export interface PushAddress {
  endpoint: string
  keys: { p256dh: string; auth: string }
}

/** A phone and the page that a tap on its notification opens. */
interface SignedUp extends PushAddress {
  path: string
}

const MOST_PHONES = 5

const hashOf = (ctx: Ctx, endpoint: string) => ctx.keyedHash(`guests.app_subscription:${endpoint}`)

/** Offered only once the company confirmed that it may do telemarketing at all. */
export const appOffersOpen = async (ctx: Ctx): Promise<boolean> =>
  (await marketingSettings(ctx)).approvalConfirmed

/** The guest asked, on their own phone, to be shown offers there. Their yes is recorded as any other. */
export async function subscribeApp(
  ctx: Ctx,
  guestId: string,
  address: SignedUp,
  language: 'en' | 'ar',
): Promise<void> {
  const endpointHash = await hashOf(ctx, address.endpoint)
  const values = {
    guestId,
    pushSealed: await ctx.seal(JSON.stringify(address)),
    language,
  }
  await ctx.tx
    .insertInto('guests.appSubscription')
    .values({
      id: sql<string>`platform.stable_id('guests.app_subscription', ${ctx.companyId}::text, ${endpointHash}::text)`,
      companyId: ctx.companyId,
      endpointHash,
      createdAt: ctx.now.toISOString(),
      ...values,
    })
    .onConflict((c) => c.column('id').doUpdateSet(values))
    .execute()
  // Offers are sent to each in turn, so a guest has only so many phones: the oldest give way.
  await ctx.tx
    .deleteFrom('guests.appSubscription')
    .where('guestId', '=', guestId)
    .where('id', 'not in', (eb) =>
      eb
        .selectFrom('guests.appSubscription')
        .select('id')
        .where('guestId', '=', guestId)
        .orderBy('createdAt', 'desc')
        .orderBy('id', 'desc')
        .limit(MOST_PHONES),
    )
    .execute()
  await recordConsent(ctx, guestId, {
    purpose: 'marketing',
    channel: 'app',
    granted: true,
    source: 'app',
    language,
  })
}

/** This phone stops. Once no phone of theirs is left, their yes is taken back too. */
export async function unsubscribeApp(ctx: Ctx, endpoint: string, language: 'en' | 'ar'): Promise<void> {
  const gone = await ctx.tx
    .deleteFrom('guests.appSubscription')
    .where('endpointHash', '=', await hashOf(ctx, endpoint))
    .returning('guestId')
    .executeTakeFirst()
  if (!gone) return
  const left = await ctx.tx
    .selectFrom('guests.appSubscription')
    .select('id')
    .where('guestId', '=', gone.guestId)
    .executeTakeFirst()
  if (!left) {
    await recordConsent(ctx, gone.guestId, {
      purpose: 'marketing',
      channel: 'app',
      granted: false,
      source: 'app',
      language,
    })
  }
}

/** A few at a time, so that a slow push service does not hold the database for long. */
const AT_ONCE = 20

/**
 * Sends campaign offers to installed apps. Who and when is decided as for every campaign: consent, sending hours and
 * the most a week.
 */
export async function sendAppOffers(ctx: Ctx): Promise<void> {
  const due = await dueMessages(ctx, AT_ONCE, 'app')
  if (due.length === 0) return
  const company = (await getCompany(ctx)).name
  for (const message of due) {
    const numbers = (await phonesOf(ctx, [message.guestId])).get(message.guestId) ?? []
    if (await onDoNotCall(ctx, numbers)) {
      await markMessage(ctx, message.messageId, 'failed')
      continue
    }
    const phones = await ctx.tx
      .selectFrom('guests.appSubscription')
      .select(['id', 'pushSealed'])
      .where('guestId', '=', message.guestId)
      .execute()
    let sent = false
    for (const phone of phones) {
      const [opened = ''] = await ctx.unseal([phone.pushSealed])
      const address = JSON.parse(opened) as SignedUp
      const status = await sendPush(ctx.services, address, {
        title: company,
        body: message.text,
        url: address.path,
      }).catch(() => 0)
      if (status >= 200 && status < 300) sent = true
      // The app was removed or the permission taken back.
      if (status === 404 || status === 410) {
        await ctx.tx.deleteFrom('guests.appSubscription').where('id', '=', phone.id).execute()
      }
    }
    await markMessage(ctx, message.messageId, sent ? 'sent' : 'failed')
  }
}
