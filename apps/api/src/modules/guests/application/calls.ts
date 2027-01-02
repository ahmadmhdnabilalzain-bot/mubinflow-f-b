import type { GuestCallAttempt } from '@mubinflow/contracts'
import { localDate, UAE_OFFSET_MINUTES } from '@mubinflow/core'
import { TELEPHONE_MARKETING } from '@mubinflow/uae-rules'
import type { Ctx } from '../../../platform/context.ts'
import { onDoNotCall } from '../../../platform/do-not-call.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { marketingSettings } from './campaigns.ts'
import { consentHistory, currentConsent } from './consent.ts'
import { lockGuest, phonesOf, requireGuest } from './profiles.ts'

export async function callsTo(ctx: Ctx, id: string): Promise<GuestCallAttempt[]> {
  const guest = await requireGuest(ctx, id)
  const rows = await ctx.tx
    .selectFrom('guests.callAttempt')
    .select(['id', 'at', 'answered', 'madeBy'])
    .where('guestId', '=', guest.id)
    .orderBy('at', 'desc')
    .limit(20)
    .execute()
  return rows
}

/** Refuses a call the law does not allow, and writes down the one it does before anybody dials. */
export async function startCall(ctx: Ctx, id: string): Promise<{ id: string; phone: string }> {
  const guest = await requireGuest(ctx, id)
  await lockGuest(ctx, guest.id)
  if (!(await marketingSettings(ctx)).approvalConfirmed) {
    throw invalid('approval_needed', 'Confirm your telemarketing approval in the campaign settings first')
  }
  if (!currentConsent(await consentHistory(ctx, guest.id)).marketing.includes('call')) {
    throw conflict('call_no_consent', 'This guest has not agreed to marketing calls')
  }
  const phones = (await phonesOf(ctx, [guest.id])).get(guest.id) ?? []
  const phone = phones[0]
  if (!phone) throw invalid('call_no_number', 'No phone number is kept for this guest')
  if (await onDoNotCall(ctx, phones)) {
    throw conflict('call_do_not_call', 'This number is on the do-not-call list')
  }
  const time = new Date(ctx.now.getTime() + UAE_OFFSET_MINUTES * 60_000).toISOString().slice(11, 16)
  const rule = TELEPHONE_MARKETING
  if (time < rule.from || time >= rule.to) {
    throw conflict('call_hours', `Marketing calls are made between ${rule.from} and ${rule.to}`, {
      from: rule.from,
      to: rule.to,
    })
  }
  const week = await ctx.tx
    .selectFrom('guests.callAttempt')
    .select(['at', 'answered'])
    .where('guestId', '=', guest.id)
    .where('at', '>', new Date(ctx.now.getTime() - 7 * 86_400_000).toISOString())
    .execute()
  const today = localDate(ctx.now)
  if (week.filter((c) => localDate(new Date(c.at)) === today).length >= rule.perDay) {
    throw conflict('call_today', 'This guest was already called today')
  }
  if (week.filter((c) => !c.answered).length >= rule.unansweredPerWeek) {
    throw conflict('call_week', 'Two calls this week went unanswered. Leave it until next week')
  }
  const attempt = ctx.newId()
  await ctx.tx
    .insertInto('guests.callAttempt')
    .values({
      id: attempt,
      companyId: ctx.companyId,
      guestId: guest.id,
      at: ctx.now.toISOString(),
      madeBy: ctx.actor.name,
    })
    .execute()
  await ctx.audit('guests.marketing_call', { entity: 'guest', entityId: guest.id })
  await ctx.live('guests', { id: guest.id, branchId: null })
  return { id: attempt, phone }
}

export async function callOutcome(ctx: Ctx, id: string, answered: boolean): Promise<void> {
  const row = await ctx.tx
    .updateTable('guests.callAttempt')
    .set({ answered })
    .where('id', '=', id)
    .returning('guestId')
    .executeTakeFirst()
  if (!row) throw notFound('Call')
  await ctx.live('guests', { id: row.guestId, branchId: null })
}
