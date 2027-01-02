import { Audience, type Campaign, type CampaignInput, MarketingSettings } from '@mubinflow/contracts'
import { type SqlBool, sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { hashToken } from '../../../platform/crypto.ts'
import { json } from '../../../platform/db.ts'
import { onDoNotCall } from '../../../platform/do-not-call.ts'
import { invalid, notFound } from '../../../platform/errors.ts'
import { itemIndex } from '../../catalog/index.ts'
import { getCompany } from '../../identity/index.ts'
import { heldBack } from '../domain/assistant.ts'
import {
  alcoholWords,
  DEFAULT_MARKETING,
  inSendingHours,
  messageBody,
  withinOuterHours,
} from '../domain/marketing.ts'
import { liveGuests } from './queries.ts'
import { narrowTo, reachable } from './segments.ts'

const KEY = 'guests.marketing'
export const marketingSettings = (ctx: Ctx) => ctx.setting(KEY, MarketingSettings, DEFAULT_MARKETING)

export async function saveMarketingSettings(ctx: Ctx, input: MarketingSettings): Promise<void> {
  if (!withinOuterHours(input.from, input.to)) {
    throw invalid('outside_law_hours', 'Marketing may only be sent between 07:00 and 21:00')
  }
  await ctx.saveSetting(KEY, input, null)
  await ctx.audit('guests.marketing_settings_changed', { details: { ...input } })
  await ctx.live('guests', { branchId: null })
}

export async function createCampaign(ctx: Ctx, input: CampaignInput): Promise<{ id: string }> {
  const settings = await marketingSettings(ctx)
  if (!settings.approvalConfirmed) {
    throw invalid('approval_needed', 'Confirm your telemarketing approval in the campaign settings first')
  }
  const drinks = (await itemIndex(ctx))
    .filter((i) => i.type === 'alcohol')
    .flatMap((i) => [i.name, ...(i.nameAr ? [i.nameAr] : [])])
  const words = alcoholWords(`${input.name} ${input.messageEn} ${input.messageAr}`, drinks)
  if (words.length) {
    throw invalid('alcohol_advertising', `Alcohol may not be advertised: ${words.join(', ')}`, {
      words: words.join(', '),
    })
  }
  const sendAt = new Date(input.sendAt)
  if (sendAt.getTime() < ctx.now.getTime() - 5 * 60_000) throw invalid('time_past', 'That time has passed')
  if (!inSendingHours(sendAt, settings)) {
    throw invalid('outside_hours', `Messages are sent between ${settings.from} and ${settings.to}`, {
      from: settings.from,
      to: settings.to,
    })
  }
  await narrowTo(ctx, input.audience)
  const id = ctx.newId()
  await ctx.tx
    .insertInto('guests.campaign')
    .values({
      id,
      companyId: ctx.companyId,
      name: input.name,
      audience: json(input.audience),
      channel: input.channel,
      messageEn: input.messageEn,
      messageAr: input.messageAr,
      sendAt: sendAt.toISOString(),
      goal: input.goal ?? null,
      guestIds: input.guestIds ?? null,
      holdoutPercent: input.holdoutPercent ?? 0,
      status: 'scheduled',
      createdBy: ctx.actor.name,
    })
    .execute()
  await ctx.audit('guests.campaign_scheduled', {
    entity: 'campaign',
    entityId: id,
    details: { name: input.name },
  })
  await ctx.live('guests', { branchId: null })
  return { id }
}

type CampaignRow = {
  id: string
  audience: unknown
  channel: string
  messageEn: string
  messageAr: string
  guestIds: string[] | null
  holdoutPercent: number
}

const COLUMNS = ['id', 'audience', 'channel', 'messageEn', 'messageAr', 'guestIds', 'holdoutPercent'] as const

/**
 * Who a campaign would reach now, with the text each would get: consented, addressable, not blocked and not
 * messaged too often already.
 */
async function recipientsOf(ctx: Ctx, campaign: CampaignRow) {
  const settings = await marketingSettings(ctx)
  const company = await getCompany(ctx)
  const channel = campaign.channel as DueMessage['channel']
  const narrow = await narrowTo(ctx, Audience.parse(campaign.audience))
  const day = new Date(ctx.now.getTime() - 86_400_000).toISOString()
  const week = new Date(ctx.now.getTime() - 7 * 86_400_000).toISOString()
  const approved = campaign.guestIds
  const rows = await reachable(narrow(liveGuests(ctx)), channel)
    .$if(approved !== null, (q) => q.where('g.id', 'in', approved as string[]))
    .select([
      'g.id',
      'g.language',
      'g.unsubscribeToken',
      'g.email',
      sql<
        string | null
      >`(select p.number from guests.phone p where p.guest_id = g.id order by p.position limit 1)`.as(
        'number',
      ),
    ])
    // At most one a day, and no more than the chosen number a week.
    .where(sql<SqlBool>`not exists (select 1 from guests.campaign_message m where m.guest_id = g.id
      and m.status in ('pending', 'sent') and m.due_at > ${day})`)
    .where(sql<SqlBool>`(select count(*) from guests.campaign_message m where m.guest_id = g.id
      and m.status in ('pending', 'sent') and m.due_at > ${week}) < ${settings.maxPerWeek}`)
    .execute()
  const held = heldBack(
    rows.map((r) => r.id),
    campaign.holdoutPercent,
    (id) => hashToken(`${campaign.id}:${id}`),
  )
  return rows.map((row) => {
    const language = row.language as 'en' | 'ar'
    return {
      held: held.has(row.id),
      guestId: row.id,
      channel,
      // An installed app is written to through its own subscriptions, found when sending.
      address: channel === 'app' ? 'app' : ((channel === 'email' ? row.email : row.number) ?? ''),
      language,
      // A notification already carries the venue's name, and is stopped from the app itself.
      body:
        channel === 'app'
          ? (language === 'ar' ? campaign.messageAr : campaign.messageEn).trim()
          : messageBody(
              language === 'ar' ? campaign.messageAr : campaign.messageEn,
              language,
              company.name,
              `${ctx.services.guestUrl()}/unsubscribe/${row.unsubscribeToken}`,
            ),
    }
  })
}

/** Writes the messages of campaigns whose time has come, inside the allowed hours. */
export async function prepareCampaigns(ctx: Ctx): Promise<void> {
  if (!inSendingHours(ctx.now, await marketingSettings(ctx))) return
  const due = await ctx.tx
    .selectFrom('guests.campaign')
    .select(COLUMNS)
    .where('status', '=', 'scheduled')
    .where('sendAt', '<=', ctx.now.toISOString())
    .orderBy('sendAt')
    .forUpdate()
    .execute()
  for (const campaign of due) {
    const recipients = await recipientsOf(ctx, campaign)
    for (let i = 0; i < recipients.length; i += 1000) {
      await ctx.tx
        .insertInto('guests.campaignMessage')
        .values(
          recipients.slice(i, i + 1000).map(({ held, ...r }) => ({
            ...r,
            id: ctx.newId(),
            companyId: ctx.companyId,
            campaignId: campaign.id,
            // Held back: never sent, and counted beside those who were written to.
            status: held ? 'held' : 'pending',
            dueAt: ctx.now.toISOString(),
          })),
        )
        .onConflict((c) => c.columns(['campaignId', 'guestId']).doNothing())
        .execute()
    }
    await ctx.tx
      .updateTable('guests.campaign')
      .set({ status: 'prepared', preparedAt: ctx.now.toISOString() })
      .where('id', '=', campaign.id)
      .execute()
    await ctx.live('guests', { branchId: null })
  }
}

export interface DueMessage {
  messageId: string
  campaignId: string
  guestId: string
  channel: 'sms' | 'whatsapp' | 'email' | 'app'
  to: string
  language: 'en' | 'ar'
  text: string
}

/**
 * Messages to send now, for the package that sends them. Empty outside the allowed hours. Consent is checked
 * again here, so someone who opted out since is left out. Report each with markMessage. Offers for installed apps are
 * sent by this module itself, so they are asked for apart.
 */
export async function dueMessages(
  ctx: Ctx,
  limit = 200,
  /** messages: to a phone, for the package that sends them. App offers and email are sent by this module. */
  way: 'messages' | 'app' | 'email' = 'messages',
): Promise<DueMessage[]> {
  if (!inSendingHours(ctx.now, await marketingSettings(ctx))) return []
  const rows = await ctx.tx
    .selectFrom('guests.campaignMessage as m')
    .innerJoin('guests.guest as g', 'g.id', 'm.guestId')
    .select(['m.id', 'm.campaignId', 'm.guestId', 'm.channel', 'm.address', 'm.language', 'm.body'])
    .where('m.companyId', '=', ctx.companyId)
    .where('m.status', '=', 'pending')
    .where('m.channel', 'in', way === 'messages' ? ['sms', 'whatsapp'] : [way])
    .where('m.dueAt', '<=', ctx.now.toISOString())
    .where('g.erasedAt', 'is', null)
    .where('g.blockedReason', 'is', null)
    .where(sql<SqlBool>`(select c.granted from guests.consent c where c.guest_id = m.guest_id
      and c.purpose = 'marketing' and c.channel = m.channel order by c.at desc, c.row_version desc limit 1)`)
    .orderBy('m.dueAt')
    .limit(limit)
    .execute()
  return rows.map((r) => ({
    messageId: r.id,
    campaignId: r.campaignId,
    guestId: r.guestId,
    channel: r.channel as DueMessage['channel'],
    to: r.address,
    language: r.language as 'en' | 'ar',
    text: r.body,
  }))
}

export async function markMessage(ctx: Ctx, messageId: string, result: 'sent' | 'failed'): Promise<void> {
  await ctx.tx
    .updateTable('guests.campaignMessage')
    .set({ status: result, sentAt: result === 'sent' ? ctx.now.toISOString() : null })
    .where('id', '=', messageId)
    .where('status', '=', 'pending')
    .execute()
  await ctx.live('guests', { branchId: null })
}

export async function listCampaigns(ctx: Ctx): Promise<{ items: Campaign[]; settings: MarketingSettings }> {
  const rows = await ctx.tx
    .selectFrom('guests.campaign')
    .select([...COLUMNS, 'name', 'goal', 'sendAt', 'preparedAt', 'status', 'createdBy'])
    .orderBy('sendAt', 'desc')
    .limit(50)
    .execute()
  const items: Campaign[] = []
  for (const row of rows) {
    const counts = await ctx.tx
      .selectFrom('guests.campaignMessage')
      .select([
        sql<number>`count(*) filter (where status not in ('cancelled', 'held'))::int`.as('recipients'),
        sql<number>`count(*) filter (where status = 'sent')::int`.as('sent'),
      ])
      .where('campaignId', '=', row.id)
      .executeTakeFirstOrThrow()
    // What the people messaged spent in the week after.
    const result = await sql<{ visits: number; spend: number }>`
      select count(distinct (f.guest_id, f.business_day))::int as visits, coalesce(sum(f.total_fils), 0)::bigint as spend
      from guests.campaign_message m
      join guests.invoice_fact f on f.guest_id = m.guest_id
        and f.issued_at >= m.due_at and f.issued_at < m.due_at + interval '7 days'
      where m.campaign_id = ${row.id} and m.status not in ('cancelled', 'held')`.execute(ctx.tx)
    const { preparedAt, ...campaign } = row
    items.push({
      ...campaign,
      comparison: await comparisonOf(ctx, row.id, preparedAt),
      audience: Audience.parse(row.audience),
      channel: row.channel as Campaign['channel'],
      status: row.status as Campaign['status'],
      ...counts,
      visits: result.rows[0]?.visits ?? 0,
      spendFils: Number(result.rows[0]?.spend ?? 0),
    })
  }
  return { items, settings: await marketingSettings(ctx) }
}

const WINDOW_MS = 7 * 86_400_000

/** What those written to spent in the week after, beside what those held back spent in the same week. */
async function comparisonOf(
  ctx: Ctx,
  campaignId: string,
  preparedAt: string | null,
): Promise<Campaign['comparison']> {
  const groups = await sql<{ held: boolean; people: number; came: number; spend: number }>`
    select (m.status = 'held') as held, count(distinct m.guest_id)::int as people,
      count(distinct f.guest_id)::int as came, coalesce(sum(f.total_fils), 0)::bigint as spend
    from guests.campaign_message m
    left join guests.invoice_fact f on f.guest_id = m.guest_id
      and f.issued_at >= m.due_at and f.issued_at < m.due_at + interval '7 days'
    where m.campaign_id = ${campaignId} and m.status in ('sent', 'held')
    group by 1`.execute(ctx.tx)
  const held = groups.rows.find((g) => g.held)
  if (!held) return null
  const written = groups.rows.find((g) => !g.held)
  return {
    written: written?.people ?? 0,
    writtenCame: written?.came ?? 0,
    writtenSpendFils: Number(written?.spend ?? 0),
    held: held.people,
    heldCame: held.came,
    heldSpendFils: Number(held.spend),
    complete: preparedAt !== null && ctx.now.getTime() - Date.parse(preparedAt) >= WINDOW_MS,
  }
}

export async function cancelCampaign(ctx: Ctx, id: string): Promise<void> {
  const row = await ctx.tx
    .updateTable('guests.campaign')
    .set({ status: 'cancelled' })
    .where('id', '=', id)
    .returning('name')
    .executeTakeFirst()
  if (!row) throw notFound('Campaign')
  await ctx.tx
    .updateTable('guests.campaignMessage')
    .set({ status: 'cancelled' })
    .where('campaignId', '=', id)
    .where('status', 'in', ['pending', 'held'])
    .execute()
  await ctx.audit('guests.campaign_cancelled', {
    entity: 'campaign',
    entityId: id,
    details: { name: row.name },
  })
  await ctx.live('guests', { branchId: null })
}

/** The list to send by hand or with another tool, until the system sends by itself. Logged. */
export async function campaignAudience(ctx: Ctx, id: string) {
  const campaign = await ctx.tx
    .selectFrom('guests.campaign')
    .select([...COLUMNS, 'status'])
    .where('id', '=', id)
    .executeTakeFirst()
  if (!campaign) throw notFound('Campaign')
  if (campaign.status === 'cancelled') return []
  const rows =
    campaign.status === 'scheduled'
      ? (await recipientsOf(ctx, campaign)).filter((r) => !r.held)
      : await ctx.tx
          .selectFrom('guests.campaignMessage')
          .select(['address', 'language', 'body'])
          .where('campaignId', '=', id)
          .where('status', 'not in', ['cancelled', 'held'])
          .execute()
  // A number on the do-not-call list is not handed out to be written to by another tool either.
  const byPhone = campaign.channel === 'whatsapp' || campaign.channel === 'sms'
  const allowed: typeof rows = []
  for (const row of rows) {
    if (!byPhone || !(await onDoNotCall(ctx, [row.address]))) allowed.push(row)
  }
  await ctx.audit('guests.audience_exported', {
    entity: 'campaign',
    entityId: id,
    details: { count: allowed.length },
  })
  return allowed.map((r) => ({ address: r.address, language: r.language as 'en' | 'ar', body: r.body }))
}
