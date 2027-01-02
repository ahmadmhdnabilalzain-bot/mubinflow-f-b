import {
  type MyNotices,
  NOTICE_KINDS,
  type NoticeChoice,
  type PushSubscriptionInput,
  type QuietHours,
} from '@mubinflow/contracts'
import { sql } from 'kysely'
import { can } from '../actor.ts'
import type { Ctx } from '../context.ts'
import { invalid } from '../errors.ts'
import { mailReady } from '../mail/account.ts'
import { checkAddressAndName, RefusedAddress } from '../outside.ts'
import { defaultChoice } from './choices.ts'
import { messengerFor } from './messenger.ts'
import { serverKeys } from './push-key.ts'

const MOST_DEVICES = 10

/** The person asking. Alerts settings are always one's own. */
const me = (ctx: Ctx): string => {
  if (!ctx.actor.id || ctx.actor.kind !== 'user') throw invalid('sign_in_needed', 'Sign in as yourself first')
  return ctx.actor.id
}

export async function myNotices(ctx: Ctx): Promise<MyNotices> {
  const userId = me(ctx)
  const saved = await ctx.tx
    .selectFrom('platform.noticePreference')
    .selectAll()
    .where('userId', '=', userId)
    .execute()
  const mine = Object.entries(NOTICE_KINDS).filter(
    ([, about]) => about.permission === null || can(ctx.actor, about.permission),
  )
  const choices = mine.map(([kind]): NoticeChoice => {
    const row = saved.find((r) => r.kind === kind)
    return row
      ? { kind, inApp: row.inApp, push: row.push, email: row.email, whatsapp: row.whatsapp }
      : defaultChoice(kind)
  })
  const quiet = await ctx.tx
    .selectFrom('platform.noticeQuiet')
    .select(['quietFrom', 'quietTo'])
    .where('userId', '=', userId)
    .executeTakeFirst()
  const user = await ctx.tx
    .selectFrom('identity.appUser')
    .select(['email', 'phone'])
    .where('id', '=', userId)
    .executeTakeFirst()
  const { count } = await ctx.tx
    .selectFrom('platform.pushSubscription')
    .select((eb) => eb.fn.countAll<string>().as('count'))
    .where('userId', '=', userId)
    .executeTakeFirstOrThrow()
  const messenger = messengerFor(ctx.services)
  const first = await ctx.tx
    .selectFrom('identity.branch')
    .select('id')
    .where('deletedAt', 'is', null)
    .orderBy('createdAt')
    .limit(1)
    .executeTakeFirst()
  return {
    choices,
    quiet: { from: quiet?.quietFrom ?? null, to: quiet?.quietTo ?? null },
    email: user?.email ?? null,
    phone: user?.phone ?? null,
    mailConnected: await mailReady(ctx),
    messagesConnected: Boolean(messenger && first && (await messenger.ready(ctx.inBranch(first.id)))),
    pushKey: (await serverKeys(ctx.services)).publicKey,
    devices: Number(count),
  }
}

export async function saveChoice(ctx: Ctx, choice: NoticeChoice): Promise<void> {
  const userId = me(ctx)
  if (!NOTICE_KINDS[choice.kind]) throw invalid('unknown_alert', 'There is no such alert')
  const { kind, ...values } = choice
  await ctx.lock(`notices.choice:${userId}:${kind}`)
  await ctx.tx
    .insertInto('platform.noticePreference')
    .values({
      id: sql<string>`platform.stable_id('notice_preference', ${ctx.companyId}::text, ${userId}::text, ${kind}::text)`,
      companyId: ctx.companyId,
      userId,
      kind,
      ...values,
    })
    .onConflict((c) => c.columns(['companyId', 'userId', 'kind']).doUpdateSet(values))
    .execute()
}

export async function saveQuiet(ctx: Ctx, quiet: QuietHours): Promise<void> {
  const userId = me(ctx)
  const values = {
    quietFrom: quiet.from && quiet.to ? quiet.from : null,
    quietTo: quiet.from && quiet.to ? quiet.to : null,
  }
  await ctx.lock(`notices.quiet:${userId}`)
  await ctx.tx
    .insertInto('platform.noticeQuiet')
    .values({
      id: sql<string>`platform.stable_id('notice_quiet', ${ctx.companyId}::text, ${userId}::text)`,
      companyId: ctx.companyId,
      userId,
      ...values,
    })
    .onConflict((c) => c.columns(['companyId', 'userId']).doUpdateSet(values))
    .execute()
}

export async function subscribe(ctx: Ctx, input: PushSubscriptionInput): Promise<void> {
  const userId = me(ctx)
  await checkAddressAndName(input.endpoint).catch((error) => {
    if (!(error instanceof RefusedAddress)) throw error
    throw invalid('address_refused', 'This web address is not allowed')
  })
  // A browser that another person used before now belongs to the one signed in.
  await ctx.tx.deleteFrom('platform.pushSubscription').where('endpoint', '=', input.endpoint).execute()
  await ctx.tx
    .insertInto('platform.pushSubscription')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      userId,
      endpoint: input.endpoint,
      p256dh: input.keys.p256dh,
      auth: input.keys.auth,
    })
    .execute()
  // Every alert is sent to each of them in turn, so a person has only so many: the oldest give way.
  await ctx.tx
    .deleteFrom('platform.pushSubscription')
    .where('userId', '=', userId)
    .where('id', 'not in', (eb) =>
      eb
        .selectFrom('platform.pushSubscription')
        .select('id')
        .where('userId', '=', userId)
        .orderBy('id', 'desc')
        .limit(MOST_DEVICES),
    )
    .execute()
}

export async function unsubscribe(ctx: Ctx, endpoint: string): Promise<void> {
  await ctx.tx
    .deleteFrom('platform.pushSubscription')
    .where('endpoint', '=', endpoint)
    .where('userId', '=', me(ctx))
    .execute()
}
