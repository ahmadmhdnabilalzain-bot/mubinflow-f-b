import type { TextKind } from '@mubinflow/contracts'
import { fillMessage, normalisePhone, placesIn } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { guestContact } from '../../guests/index.ts'
import { getBranch, listBrands } from '../../identity/index.ts'
import { templateValue, withoutLinks } from '../domain/texts.ts'
import { stableId } from '../infrastructure/stable.ts'
import { connectedChannels } from './settings.ts'
import { textOf } from './texts.ts'
import { ensureThread } from './threads.ts'

/** What else travels with a queued message. */
export interface Extra {
  choices?: { id: string; title: string }[]
  listLabel?: string
  template?: { name: string; language: 'en' | 'ar'; values: string[] }
  /** What stands where a template value says {secret}. */
  sealedSecret?: string
}

export interface Queued {
  threadId: string
  channel: 'whatsapp' | 'sms'
  kind: string
  body: string
  /** The same key is only ever queued once, on whichever server. */
  dedupeKey?: string
  expiresAt?: Date | null
  extra?: Extra
  sentBy?: string | null
  marketing?: boolean
  campaignMessageId?: string
  /** Written down but not sent, and why. */
  skipped?: string
  sealedBody?: string
}

/** Writes a message down for sending. The server that sends picks it up; see delivery.ts. */
export async function queueMessage(ctx: Ctx, message: Queued): Promise<string | null> {
  const id = message.dedupeKey ? await stableId(ctx, 'inbox.message', message.dedupeKey) : ctx.newId()
  const row = await ctx.tx
    .insertInto('inbox.message')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      threadId: message.threadId,
      channel: message.channel,
      direction: 'out',
      kind: message.kind,
      body: message.body,
      sealedBody: message.sealedBody ?? null,
      at: ctx.now.toISOString(),
      status: message.skipped ? 'skipped' : 'queued',
      problem: message.skipped ?? null,
      sentBy: message.sentBy ?? null,
      expiresAt: message.expiresAt?.toISOString() ?? null,
      extra: json(message.extra ?? {}),
      marketing: message.marketing ?? false,
      campaignMessageId: message.campaignMessageId ?? null,
    })
    .onConflict((c) => c.doNothing())
    .returning('id')
    .executeTakeFirst()
  if (row) await ctx.live('inbox', { id: message.threadId })
  return row?.id ?? null
}

/** The name guests know the branch by, in their language. */
export async function venueName(ctx: Ctx, language: 'en' | 'ar'): Promise<string> {
  const [brand] = await listBrands(ctx)
  const named = brand ?? (await getBranch(ctx))
  return (language === 'ar' && named.nameAr) || named.name
}

export interface Announcement {
  kind: TextKind
  phone: string
  name: string | null
  guestId: string | null
  language: 'en' | 'ar'
  /** Values of the places the text uses, besides the venue's name. */
  values: Record<string, string>
  dedupeKey: string
  expiresAt: Date | null
  /** What to keep readable instead of the text, when the text is a secret. */
  hidden?: string
  /** A value, such as a code, that the inbox and the database must not show. The rest of the text stays readable. */
  conceal?: 'code'
  /** No more of this kind to one number in a day. */
  perDay?: number
}

async function sentToday(ctx: Ctx, threadId: string, kind: Announcement['kind']): Promise<number> {
  const { count } = await ctx.tx
    .selectFrom('inbox.message')
    .select((eb) => eb.fn.countAll<string>().as('count'))
    .where('threadId', '=', threadId)
    .where('kind', '=', kind)
    .where('at', '>', new Date(ctx.now.getTime() - 86_400_000).toISOString())
    .executeTakeFirstOrThrow()
  return Number(count)
}

/** Sends one of the system's texts to a guest, by whatever the branch has connected. */
export async function announce(ctx: Ctx, a: Announcement): Promise<string | null> {
  const phone = normalisePhone(a.phone)
  if (!phone) return null
  const text = await textOf(ctx, a.kind)
  if (!text.enabled) return null
  const wording = a.language === 'ar' ? text.bodyAr : text.bodyEn
  const values: Record<string, string> = {
    name: withoutLinks(a.name ?? ''),
    venue: await venueName(ctx, a.language),
    ...a.values,
  }
  const body = fillMessage(wording, values)
  const hidden = a.conceal ? fillMessage(wording, { ...values, [a.conceal]: '••••' }) : a.hidden
  const channels = await connectedChannels(ctx)
  const threadId = await ensureThread(ctx, phone, { name: a.name, guestId: a.guestId })
  if (a.perDay && (await sentToday(ctx, threadId, a.kind)) >= a.perDay) return null
  const template = text.whatsappTemplate
    ? {
        name: text.whatsappTemplate,
        language: a.language,
        values: placesIn(wording).map((p) => templateValue(values[p] ?? '')),
      }
    : undefined
  return queueMessage(ctx, {
    threadId,
    // A code must arrive whether or not the guest ever wrote to us, which a text message does.
    channel: channels.sms && (hidden || !channels.whatsapp) ? 'sms' : 'whatsapp',
    kind: a.kind,
    body: hidden ?? body,
    ...(hidden ? { sealedBody: await ctx.seal(body) } : {}),
    dedupeKey: a.dedupeKey,
    expiresAt: a.expiresAt,
    ...(template && !hidden ? { extra: { template } } : {}),
    ...(channels.whatsapp || channels.sms ? {} : { skipped: 'no_channel' }),
  })
}

const MINUTE = 60_000

/** WhatsApp refuses a free text to somebody who never wrote to the venue, so codes need text messages. */
export const canSendCodes = async (ctx: Ctx): Promise<boolean> => (await connectedChannels(ctx)).sms

/**
 * For whoever delivers an order: tells the guest it is on its way and where to follow it. Nothing is written where no
 * channel is connected. Needs a ctx with a branch.
 */
export async function sendTrackingLink(
  ctx: Ctx,
  input: { phone: string; name: string | null; guestId: string | null; link: string; key: string },
): Promise<void> {
  const channels = await connectedChannels(ctx)
  if (!channels.whatsapp && !channels.sms) return
  const guest = input.guestId ? await guestContact(ctx, { id: input.guestId }) : null
  await announce(ctx, {
    kind: 'driver_on_way',
    phone: input.phone,
    name: input.name ?? guest?.name ?? null,
    guestId: guest?.id ?? null,
    language: guest?.language ?? 'en',
    values: { link: input.link },
    dedupeKey: `driver_on_way:${input.key}`,
    expiresAt: new Date(ctx.now.getTime() + 180 * MINUTE),
  })
}

/**
 * For whoever signs guests in: sends the code. It is kept sealed, so that the inbox never shows it. Needs a ctx with a
 * branch.
 */
export async function sendSignInCode(
  ctx: Ctx,
  input: { phone: string; code: string; language: 'en' | 'ar' },
): Promise<void> {
  await announce(ctx, {
    kind: 'sign_in_code',
    phone: input.phone,
    name: null,
    guestId: null,
    language: input.language,
    values: { code: input.code },
    hidden: '••••••',
    dedupeKey: `code:${input.phone}:${input.code}:${Math.floor(ctx.now.getTime() / (10 * MINUTE))}`,
    expiresAt: new Date(ctx.now.getTime() + 10 * MINUTE),
  })
}

/** Whether a gift card's code can reach anybody's phone: a text message, with the text switched on. */
export const canSendGiftCards = async (ctx: Ctx): Promise<boolean> =>
  (await textOf(ctx, 'gift_card')).enabled && (await canSendCodes(ctx))

/** A gift card bought for a friend: the code by message. Needs a ctx with a branch. */
export async function sendGiftCard(
  ctx: Ctx,
  input: {
    phone: string
    name: string
    from: string
    amount: string
    code: string
    note: string
    language: 'en' | 'ar'
    key: string
  },
): Promise<void> {
  await announce(ctx, {
    kind: 'gift_card',
    phone: input.phone,
    name: input.name,
    guestId: null,
    language: input.language,
    values: { from: input.from, amount: input.amount, code: input.code, note: input.note },
    conceal: 'code',
    dedupeKey: `gift_card:${input.key}`,
    expiresAt: new Date(ctx.now.getTime() + 72 * 60 * MINUTE),
  })
}

/** Whether a link of this kind can reach a guest: something is connected and the text is not switched off. */
export async function canMessageGuests(ctx: Ctx, kind: 'receipt' | 'payment_link'): Promise<boolean> {
  if (!(await textOf(ctx, kind)).enabled) return false
  const channels = await connectedChannels(ctx)
  return channels.whatsapp || channels.sms
}

/** A link a guest is waiting for: their receipt, or the page to pay an order. Needs a ctx with a branch. */
export async function sendGuestLink(
  ctx: Ctx,
  input: {
    kind: 'receipt' | 'payment_link'
    phone: string
    link: string
    number?: string
    amount?: string
    language: 'en' | 'ar'
    key: string
  },
): Promise<void> {
  await announce(ctx, {
    kind: input.kind,
    phone: input.phone,
    name: null,
    guestId: null,
    language: input.language,
    values: { link: input.link, number: input.number ?? '', amount: input.amount ?? '' },
    dedupeKey: `${input.kind}:${input.key}`,
    expiresAt: new Date(ctx.now.getTime() + 24 * 60 * MINUTE),
  })
}

/** Whether this branch can write to a supplier by WhatsApp. */
export async function canMessageSupplier(ctx: Ctx): Promise<boolean> {
  return (await connectedChannels(ctx)).whatsapp
}

/**
 * For purchasing: a WhatsApp message to a supplier's number. It appears in the inbox like any other conversation, so a
 * reply is seen there. Returns the message, whose state `messageStates` tells. Needs a ctx with a branch.
 */
export async function sendSupplierMessage(
  ctx: Ctx,
  input: {
    /** International form. */
    phone: string
    name: string
    text: string
    dedupeKey: string
    /** An approved text, needed when the supplier has not written to us in the last 24 hours. */
    template?: Extra['template']
    /** A part of the text, such as a link's key, that nobody may read in the inbox or the database. */
    secret?: string
  },
): Promise<string | null> {
  const { secret } = input
  const hidden = (text: string, by: string) => (secret ? text.replaceAll(secret, by) : text)
  const template = input.template && {
    ...input.template,
    values: input.template.values.map((value) => hidden(value, '{secret}')),
  }
  const threadId = await ensureThread(ctx, input.phone, { name: input.name })
  return queueMessage(ctx, {
    threadId,
    channel: 'whatsapp',
    kind: 'supplier_order',
    body: hidden(input.text, '…'),
    ...(secret ? { sealedBody: await ctx.seal(input.text) } : {}),
    dedupeKey: input.dedupeKey,
    expiresAt: new Date(ctx.now.getTime() + 24 * 60 * MINUTE),
    extra: {
      ...(template ? { template } : {}),
      ...(secret ? { sealedSecret: await ctx.seal(secret) } : {}),
    },
    sentBy: ctx.actor.name,
  })
}

/** How far each message got. One that gave up waiting counts as failed. */
export async function messageStates(
  ctx: Ctx,
  ids: readonly string[],
): Promise<
  Map<
    string,
    { status: 'queued' | 'sending' | 'sent' | 'delivered' | 'read' | 'failed'; problem: string | null }
  >
> {
  if (ids.length === 0) return new Map()
  const rows = await ctx.tx
    .selectFrom('inbox.message')
    .select(['id', 'status', 'problem'])
    .where('id', 'in', [...ids])
    .execute()
  const known = ['queued', 'sending', 'sent', 'delivered', 'read'] as const
  return new Map(
    rows.map((r) => [
      r.id,
      { status: known.find((s) => s === r.status) ?? ('failed' as const), problem: r.problem },
    ]),
  )
}

/** Whether a quotation can go to a client's phone from this branch. */
export async function canSendQuotations(ctx: Ctx): Promise<boolean> {
  if (!(await textOf(ctx, 'quotation')).enabled) return false
  const channels = await connectedChannels(ctx)
  return channels.whatsapp || channels.sms
}

/** The link to a quotation. Returns the message, so that the sender can show how far it got. Needs a ctx with a branch. */
export async function sendQuotationLink(
  ctx: Ctx,
  input: { phone: string; name: string; link: string; language: 'en' | 'ar'; key: string },
): Promise<string | null> {
  return announce(ctx, {
    kind: 'quotation',
    phone: input.phone,
    name: input.name,
    guestId: null,
    language: input.language,
    values: { link: input.link },
    dedupeKey: `quotation:${input.key}`,
    expiresAt: new Date(ctx.now.getTime() + 24 * 60 * MINUTE),
  })
}

/** Whether a colleague can be told by WhatsApp or text message from this branch. */
export async function canAlertStaff(ctx: Ctx): Promise<boolean> {
  if (!(await textOf(ctx, 'staff_alert')).enabled) return false
  const channels = await connectedChannels(ctx)
  return channels.whatsapp || channels.sms
}

/** A short alert to a colleague's phone: the few words that may show on a locked screen, and where to look. */
export async function sendStaffAlert(
  ctx: Ctx,
  input: { phone: string; name: string; language: 'en' | 'ar'; title: string; link: string; key: string },
): Promise<void> {
  await announce(ctx, {
    kind: 'staff_alert',
    phone: input.phone,
    name: input.name,
    guestId: null,
    language: input.language,
    values: { title: input.title, link: input.link },
    dedupeKey: `alert:${input.key}`,
    expiresAt: new Date(ctx.now.getTime() + 12 * 60 * MINUTE),
  })
}
