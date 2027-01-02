import type { Permission } from '@mubinflow/contracts'
import { can, SYSTEM_ACTOR } from '../actor.ts'
import type { Ctx } from '../context.ts'
import { mailReady } from '../mail/account.ts'
import { permissionsOfUser } from '../session.ts'
import { defaultChoice } from './choices.ts'
import { notBefore } from './quiet.ts'

/** An alert that reaches a server days late, after a venue was cut off, is not news any more. */
const OLDEST_MS = 12 * 3_600_000

interface Notice {
  id: string
  userId: string | null
  permission: string | null
  branchId: string | null
  kind: string
  severity: string
  createdAt: string
}

async function recipients(ctx: Ctx, notice: Notice) {
  let query = ctx.tx
    .selectFrom('identity.appUser')
    .select(['id', 'email', 'phone'])
    .where('status', '=', 'active')
    .where('deletedAt', 'is', null)
  if (notice.userId) query = query.where('id', '=', notice.userId)
  const people = await query.execute()
  if (notice.userId) return people
  const holders: typeof people = []
  for (const person of people) {
    const held = await permissionsOfUser(ctx.tx, person.id)
    const actor = { ...SYSTEM_ACTOR, kind: 'user' as const, ...held }
    if (can(actor, notice.permission as Permission, notice.branchId)) holders.push(person)
  }
  return holders
}

/** Decides who gets a message by which way and when, and writes it down for the sender. Harmless to repeat. */
export async function planNotice(ctx: Ctx, notificationId: string): Promise<void> {
  const notice = await ctx.tx
    .selectFrom('platform.notification')
    .select(['id', 'userId', 'permission', 'branchId', 'kind', 'severity', 'createdAt'])
    .where('id', '=', notificationId)
    .executeTakeFirst()
  if (!notice || ctx.now.getTime() - Date.parse(notice.createdAt) > OLDEST_MS) return
  const mail = await mailReady(ctx)
  for (const person of await recipients(ctx, notice)) {
    const saved = await ctx.tx
      .selectFrom('platform.noticePreference')
      .select(['push', 'email', 'whatsapp'])
      .where('userId', '=', person.id)
      .where('kind', '=', notice.kind)
      .executeTakeFirst()
    const choice = saved ?? defaultChoice(notice.kind)
    const channels: ('push' | 'email' | 'whatsapp')[] = []
    if (choice.push) {
      const phone = await ctx.tx
        .selectFrom('platform.pushSubscription')
        .select('id')
        .where('userId', '=', person.id)
        .limit(1)
        .executeTakeFirst()
      if (phone) channels.push('push')
    }
    if (choice.email && person.email && mail) channels.push('email')
    if (choice.whatsapp && person.phone) channels.push('whatsapp')
    if (channels.length === 0) continue
    const quiet = await ctx.tx
      .selectFrom('platform.noticeQuiet')
      .select(['quietFrom', 'quietTo'])
      .where('userId', '=', person.id)
      .executeTakeFirst()
    const when =
      notice.severity === 'critical'
        ? ctx.now
        : notBefore(ctx.now, { from: quiet?.quietFrom ?? null, to: quiet?.quietTo ?? null })
    await ctx.tx
      .insertInto('platform.noticeDelivery')
      .values(
        channels.map((channel) => ({
          id: ctx.newId(),
          companyId: ctx.companyId,
          notificationId: notice.id,
          userId: person.id,
          channel,
          notBefore: when.toISOString(),
        })),
      )
      .onConflict((c) => c.columns(['companyId', 'notificationId', 'userId', 'channel']).doNothing())
      .execute()
  }
}
