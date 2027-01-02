import {
  CONSENT_WORDING,
  type ConsentRecord,
  MARKETING_CHANNELS,
  type MarketingChannel,
} from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'

export interface ConsentChange {
  purpose: 'allergy' | 'marketing' | 'family'
  channel: MarketingChannel | null
  granted: boolean
  source: string
  language: 'en' | 'ar'
}

/** Consent is only ever added to, with the time, the source and the words the guest saw. */
export async function recordConsent(ctx: Ctx, guestId: string, change: ConsentChange): Promise<void> {
  await ctx.tx
    .insertInto('guests.consent')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      guestId,
      ...change,
      at: ctx.now.toISOString(),
      wording: CONSENT_WORDING[change.purpose][change.language],
      recordedBy: ctx.actor.kind === 'user' || ctx.actor.kind === 'device' ? ctx.actor.name : null,
    })
    .execute()
}

export async function consentHistory(ctx: Ctx, guestId: string): Promise<ConsentRecord[]> {
  const rows = await ctx.tx
    .selectFrom('guests.consent')
    .select(['id', 'purpose', 'channel', 'granted', 'at', 'source', 'wording', 'recordedBy'])
    .where('guestId', '=', guestId)
    .orderBy('at', 'desc')
    .orderBy('rowVersion', 'desc')
    .execute()
  return rows as ConsentRecord[]
}

/** The latest answer for each purpose and channel, from a history sorted newest first. */
export function currentConsent(history: ConsentRecord[]) {
  // Something asked on a web page and never confirmed is no answer of the guest's, neither yes nor no.
  const answers = history.filter((c) => c.source !== 'sign_up_asked')
  const latest = (purpose: string, channel: string | null) =>
    answers.find((c) => c.purpose === purpose && c.channel === channel)
  return {
    allergy: latest('allergy', null)?.granted ?? false,
    family: latest('family', null)?.granted ?? false,
    marketing: MARKETING_CHANNELS.filter((channel) => latest('marketing', channel)?.granted),
    /** Whether the guest ever answered for this channel. */
    answered: (channel: MarketingChannel) => latest('marketing', channel) !== undefined,
  }
}
