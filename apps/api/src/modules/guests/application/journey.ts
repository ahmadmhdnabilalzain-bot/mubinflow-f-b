/**
 * Follows every new guest from the first visit to the third. Where the owner switched it on, a guest who has not come
 * again is written to in the owner's words, as an ordinary campaign: consent, sending hours, the weekly limit, the
 * do-not-call list and the stop link all hold, and its results stand beside the other campaigns.
 */
import { type JourneyGuest, type JourneyOverview, JourneySettings } from '@mubinflow/contracts'
import { addDays, localDate } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import { JOURNEY_DAYS, journeyOf } from '../domain/journey.ts'
import { inSendingHours } from '../domain/marketing.ts'
import { createCampaign, marketingSettings } from './campaigns.ts'
import { consentHistory, currentConsent } from './consent.ts'
import { catchUpHabits } from './habits.ts'
import { liveGuests } from './queries.ts'

const KEY = 'guests.journey'
const STEPS = ['first', 'second'] as const
type Step = (typeof STEPS)[number]
/** How far back the guests whose weeks are over are counted. */
const LOOK_BACK_DAYS = 84

export const DEFAULT_JOURNEY: JourneySettings = {
  send: false,
  channel: 'whatsapp',
  first: { afterDays: 5, messageEn: '', messageAr: '' },
  second: { afterDays: 5, messageEn: '', messageAr: '' },
}

export const journeySettings = (ctx: Ctx) => ctx.setting(KEY, JourneySettings, DEFAULT_JOURNEY)

export async function saveJourneySettings(ctx: Ctx, input: JourneySettings): Promise<void> {
  if (input.send) {
    const empty = STEPS.some((s) => input[s].messageEn.length < 5 || input[s].messageAr.length < 5)
    if (empty) throw invalid('journey_words', 'Write both messages in English and Arabic first')
    if (!(await marketingSettings(ctx)).approvalConfirmed) {
      throw invalid('approval_needed', 'Confirm your telemarketing approval in the campaign settings first')
    }
  }
  await ctx.saveSetting(KEY, input, null)
  await ctx.audit('guests.journey_changed', { details: { send: input.send } })
  await ctx.live('guests', { branchId: null })
}

/** New guests whose first visit was in this many days, with where each stands. */
async function newGuests(ctx: Ctx, sinceDays: number) {
  const today = localDate(ctx.now)
  const rows = await liveGuests(ctx)
    .select(['g.id', 'g.name', 'g.regularNumber', 'h.visitDays'])
    // A list brought over says nothing about when somebody first came.
    .where('g.source', '!=', 'import')
    .where('g.blockedReason', 'is', null)
    .where('h.firstVisit', '>=', addDays(today, -sinceDays))
    .execute()
  return rows.flatMap((row) => {
    const journey = journeyOf(row.visitDays ?? [], today)
    return journey ? [{ ...row, journey }] : []
  })
}

/** Which of these agreed to offers by one of these channels. Their latest answer counts. */
async function agreed(ctx: Ctx, ids: string[], channels: ('whatsapp' | 'sms')[]): Promise<Set<string>> {
  const may = new Set<string>()
  for (const id of ids) {
    const { marketing } = currentConsent(await consentHistory(ctx, id))
    if (channels.some((channel) => marketing.includes(channel))) may.add(id)
  }
  return may
}

/** The steps a campaign was already made for, by guest, so that none is made twice. */
async function picked(ctx: Ctx): Promise<Map<string, Step>> {
  const rows = await ctx.tx
    .selectFrom('guests.campaign')
    .select(['goal', sql<string[]>`coalesce(guest_ids, '{}')`.as('ids')])
    .where('goal', 'in', ['journey:first', 'journey:second'])
    .where('createdAt', '>=', new Date(ctx.now.getTime() - 40 * 86_400_000).toISOString())
    .orderBy('goal')
    .execute()
  const steps = new Map<string, Step>()
  for (const row of rows) for (const id of row.ids) steps.set(id, row.goal?.split(':')[1] as Step)
  return steps
}

/** The last step a message really left for, or is about to: the weekly limit or a withdrawn yes can stop one. */
async function writtenTo(ctx: Ctx, ids: string[]): Promise<Map<string, Step>> {
  if (ids.length === 0) return new Map()
  const rows = await ctx.tx
    .selectFrom('guests.campaignMessage as m')
    .innerJoin('guests.campaign as c', 'c.id', 'm.campaignId')
    .select(['m.guestId', 'c.goal'])
    .where('m.guestId', 'in', ids)
    .where('m.status', 'in', ['pending', 'sent'])
    .where('c.goal', 'in', ['journey:first', 'journey:second'])
    .orderBy('c.goal')
    .execute()
  return new Map(rows.map((r) => [r.guestId, r.goal?.split(':')[1] as Step]))
}

export async function journeyOverview(ctx: Ctx): Promise<JourneyOverview> {
  const guests = await newGuests(ctx, LOOK_BACK_DAYS + JOURNEY_DAYS)
  const decided = guests.filter((g) => g.journey.state !== 'on_the_way')
  const going = guests.filter((g) => g.journey.state === 'on_the_way')
  const ids = going.map((g) => g.id)
  const may = await agreed(ctx, ids, ['whatsapp', 'sms'])
  const written = await writtenTo(ctx, ids)
  const onTheWay: JourneyGuest[] = going
    .map((g) => ({
      guestId: g.id,
      name: g.name,
      regularNumber: String(g.regularNumber),
      firstVisit: g.journey.firstVisit,
      lastVisit: g.journey.lastVisit,
      visits: g.journey.visits,
      daysLeft: g.journey.daysLeft,
      mayMessage: may.has(g.id),
      written: written.get(g.id) ?? null,
    }))
    // The ones with least time left first.
    .sort((a, b) => a.daysLeft - b.daysLeft || a.name.localeCompare(b.name))
    .slice(0, 300)
  return {
    decided: decided.length,
    cameTwice: decided.filter((g) => g.journey.visits >= 2).length,
    madeIt: decided.filter((g) => g.journey.state === 'made_it').length,
    onTheWay,
  }
}

/** Once a day: writes to those who have not come again, each step once. */
export async function followNewGuests(ctx: Ctx): Promise<number> {
  const settings = await journeySettings(ctx)
  if (!settings.send) return 0
  const marketing = await marketingSettings(ctx)
  if (!marketing.approvalConfirmed || !inSendingHours(ctx.now, marketing)) return 0
  await catchUpHabits(ctx)
  const today = localDate(ctx.now)
  const before = await picked(ctx)
  const going = (await newGuests(ctx, JOURNEY_DAYS)).filter((g) => g.journey.state === 'on_the_way')
  // Only those who agreed on this channel: nobody else is put on a list.
  const may = await agreed(
    ctx,
    going.map((g) => g.id),
    [settings.channel],
  )
  const guests = going.filter((g) => may.has(g.id))
  let count = 0
  for (const [index, step] of STEPS.entries()) {
    const { afterDays, messageEn, messageAr } = settings[step]
    const ids = guests
      .filter(
        (g) =>
          g.journey.visits === index + 1 &&
          g.journey.lastVisit <= addDays(today, -afterDays) &&
          before.get(g.id) !== step &&
          !(step === 'first' && before.get(g.id) === 'second'),
      )
      .map((g) => g.id)
    for (let i = 0; i < ids.length; i += 2000) {
      const batch = ids.slice(i, i + 2000)
      await createCampaign(ctx, {
        name: `${step === 'first' ? 'Second visit' : 'Third visit'} ${today}`,
        audience: { ready: 'all' },
        guestIds: batch,
        channel: settings.channel,
        messageEn,
        messageAr,
        sendAt: ctx.now.toISOString(),
        goal: `journey:${step}`,
      })
      count += batch.length
    }
  }
  return count
}
