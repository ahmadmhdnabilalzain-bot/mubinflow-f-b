import type { Message, ThreadDetail } from '@mubinflow/contracts'
import { fillMessage, placesIn } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { guestContact } from '../../guests/index.ts'
import { languageOf } from '../domain/chat.ts'
import { templateValue } from '../domain/texts.ts'
import { freeUntil } from '../domain/window.ts'
import { callerOf } from './caller.ts'
import { queueMessage, venueName } from './outbox.ts'
import { connectedChannels, inboxSettings } from './settings.ts'
import { textOf } from './texts.ts'
import { getThreadRow, threadSummary } from './threads.ts'

async function lastWhatsAppFrom(ctx: Ctx, threadId: string) {
  const row = await ctx.tx
    .selectFrom('inbox.message')
    .select('at')
    .where('threadId', '=', threadId)
    .where('channel', '=', 'whatsapp')
    .where('direction', '=', 'in')
    .orderBy('at', 'desc')
    .limit(1)
    .executeTakeFirst()
  return row?.at ?? null
}

/** The guest's language: their profile, else what they last wrote in, else English. */
async function languageFor(ctx: Ctx, threadId: string, phone: string): Promise<'en' | 'ar'> {
  const guest = await guestContact(ctx, { phone })
  if (guest) return guest.language
  const last = await ctx.tx
    .selectFrom('inbox.message')
    .select('body')
    .where('threadId', '=', threadId)
    .where('direction', '=', 'in')
    .where('body', '<>', '')
    .orderBy('at', 'desc')
    .limit(1)
    .executeTakeFirst()
  return last ? languageOf(last.body) : 'en'
}

/** What a free text can go by now. */
async function route(ctx: Ctx, threadId: string) {
  const channels = await connectedChannels(ctx)
  const open = freeUntil(await lastWhatsAppFrom(ctx, threadId), ctx.now)
  const by = channels.whatsapp && open ? 'whatsapp' : channels.sms ? 'sms' : null
  return { channels, freeUntil: channels.whatsapp ? open : null, by: by as 'whatsapp' | 'sms' | null }
}

export async function threadDetail(ctx: Ctx, id: string): Promise<ThreadDetail> {
  const row = await getThreadRow(ctx, id)
  const rows = await ctx.tx
    .selectFrom('inbox.message')
    .select([
      'id',
      'channel',
      'direction',
      'kind',
      'body',
      'at',
      'status',
      'problem',
      'sentBy',
      'fileId',
      'fileMime',
      'durationSeconds',
      'recordingUrl',
    ])
    .where('threadId', '=', id)
    .orderBy('at', 'desc')
    // Two in the same instant: the one written later is the later one.
    .orderBy('createdAt', 'desc')
    .orderBy('id', 'desc')
    .limit(200)
    .execute()
  const { keepRecordings, menuUrl } = await inboxSettings(ctx)
  const way = await route(ctx, id)
  return {
    thread: await threadSummary(ctx, id),
    messages: rows.reverse().map(
      (m): Message => ({
        id: m.id,
        channel: m.channel,
        direction: m.direction,
        kind: m.kind,
        body: m.body,
        at: new Date(m.at).toISOString(),
        status: m.status as Message['status'],
        problem: m.problem,
        by: m.sentBy,
        fileId: m.fileId,
        fileMime: m.fileMime,
        durationSeconds: m.durationSeconds,
        recordingUrl: keepRecordings ? m.recordingUrl : null,
      }),
    ),
    caller: await callerOf(ctx, row),
    language: await languageFor(ctx, id, row.phone),
    freeUntil: way.freeUntil,
    replyBy: way.by,
    menuUrl: menuUrl || null,
  }
}

/** A message a person writes to the guest. */
export async function reply(
  ctx: Ctx,
  threadId: string,
  input: { text: string } | { template: 'missed_call' },
): Promise<{ id: string }> {
  const thread = await getThreadRow(ctx, threadId)
  const way = await route(ctx, threadId)
  let channel = way.by
  let body: string
  let template: { name: string; language: 'en' | 'ar'; values: string[] } | undefined
  if ('text' in input) {
    body = input.text
    if (!channel) {
      if (way.channels.whatsapp) {
        throw conflict('window_closed', 'More than 24 hours passed: only approved texts can go by WhatsApp')
      }
      throw invalid('no_channel', 'Connect WhatsApp or SMS first')
    }
  } else {
    const language = await languageFor(ctx, threadId, thread.phone)
    const text = await textOf(ctx, input.template)
    const wording = language === 'ar' ? text.bodyAr : text.bodyEn
    const values: Record<string, string> = { venue: await venueName(ctx, language) }
    body = fillMessage(wording, values)
    if (text.whatsappTemplate) {
      template = {
        name: text.whatsappTemplate,
        language,
        values: placesIn(wording).map((p) => templateValue(values[p] ?? '')),
      }
      if (way.channels.whatsapp) channel = 'whatsapp'
    }
    if (!channel) {
      if (way.channels.whatsapp) {
        throw conflict(
          'template_needed',
          'Add the name of the approved WhatsApp template for this text first',
        )
      }
      throw invalid('no_channel', 'Connect WhatsApp or SMS first')
    }
  }
  const id = await queueMessage(ctx, {
    threadId,
    channel,
    kind: 'template' in input ? input.template : 'text',
    body,
    sentBy: ctx.actor.name,
    ...(template ? { extra: { template } } : {}),
    expiresAt: new Date(ctx.now.getTime() + 60 * 60_000),
  })
  // Whoever answers has seen it, and takes over from the automatic booking.
  await ctx.tx
    .updateTable('inbox.thread')
    .set({ readAt: ctx.now.toISOString(), needsPersonAt: null })
    .where('id', '=', threadId)
    .execute()
  await ctx.tx.deleteFrom('inbox.chat').where('id', '=', threadId).execute()
  return { id: id as string }
}

export async function retry(ctx: Ctx, messageId: string): Promise<void> {
  const row = await ctx.tx
    .selectFrom('inbox.message')
    .select(['status', 'threadId', 'kind', 'campaignMessageId'])
    .where('id', '=', messageId)
    .where('branchId', '=', ctx.branch)
    .where('direction', '=', 'out')
    .forUpdate()
    .executeTakeFirst()
  if (!row) throw notFound('Message')
  // Codes and campaigns are only good when they were meant to arrive. A supplier order is sent again from the order,
  // which gives it a new link.
  const once = row.kind === 'sign_in_code' || row.kind === 'supplier_order'
  if (row.status !== 'failed' || row.campaignMessageId || once) {
    throw conflict('cannot_retry', 'This message cannot be sent again')
  }
  await ctx.tx
    .updateTable('inbox.message')
    .set({
      status: 'queued',
      problem: null,
      claimedAt: null,
      at: ctx.now.toISOString(),
      expiresAt: new Date(ctx.now.getTime() + 60 * 60_000).toISOString(),
      sentBy: ctx.actor.name,
    })
    .where('id', '=', messageId)
    .execute()
  await ctx.audit('inbox.message_retried', { entity: 'message', entityId: messageId })
  await ctx.live('inbox', { id: row.threadId })
}
