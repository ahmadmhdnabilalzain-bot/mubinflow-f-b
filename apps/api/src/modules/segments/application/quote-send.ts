import { randomBytes } from 'node:crypto'
import type { CateringDetail, ClientQuote, QuoteLine } from '@mubinflow/contracts'
import { normalisePhone } from '@mubinflow/core'
import { z } from 'zod'
import { SYSTEM_ACTOR } from '../../../platform/actor.ts'
import type { Ctx } from '../../../platform/context.ts'
import { hashToken } from '../../../platform/crypto.ts'
import { withSystem } from '../../../platform/db.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { type PublicCtx, runAs } from '../../../platform/http.ts'
import { mailReady, openMail } from '../../../platform/mail/account.ts'
import { getBranch, getCompany } from '../../identity/index.ts'
import { canSendQuotations, messageStates, sendQuotationLink } from '../../inbox/index.ts'
import { startOnlinePayment, takesOnline } from '../../payments/index.ts'
import { depositDue } from '../domain/catering.ts'
import { tradingDay } from './venue.ts'

export const canSend = async (ctx: Ctx) => ({
  email: await mailReady(ctx),
  whatsapp: await canSendQuotations(ctx),
})

const linkOf = (ctx: Ctx, id: string, key: string) =>
  `${ctx.services.guestUrl()}/quote/${ctx.branch}/${id}.${key}`

/** Holds the client to one version, whether staff or the client said yes. */
export async function markAccepted(
  ctx: Ctx,
  eventId: string,
  quote: { version: number; guests: number },
  details: Record<string, unknown>,
  acceptedBy: string | null = null,
): Promise<void> {
  await ctx.tx
    .updateTable('segments.event')
    .set({ status: 'accepted', acceptedVersion: quote.version, guests: quote.guests, acceptedBy })
    .where('id', '=', eventId)
    .execute()
  await ctx.audit('segments.quote_accepted', {
    entity: 'catering_event',
    entityId: eventId,
    details: { version: quote.version, ...details },
  })
  await ctx.live('segments', { id: eventId })
}

/** Every sending of an event's quotation, with how far each got. */
export async function sendsOf(ctx: Ctx, eventId: string): Promise<CateringDetail['sends']> {
  const rows = await ctx.tx
    .selectFrom('segments.quoteSend')
    .selectAll()
    .where('eventId', '=', eventId)
    .orderBy('at', 'desc')
    .execute()
  const states = await messageStates(
    ctx,
    rows.flatMap((r) => (r.messageId ? [r.messageId] : [])),
  )
  return rows.map((r) => {
    const message = r.messageId ? states.get(r.messageId) : undefined
    const status = !message
      ? (r.status as 'queued')
      : message.status === 'failed'
        ? 'failed'
        : message.status === 'queued' || message.status === 'sending'
          ? 'queued'
          : 'sent'
    return {
      id: r.id,
      version: r.version,
      channel: r.channel as 'email',
      recipient: r.recipient,
      status,
      problem: message?.problem ?? r.problem,
      at: r.at,
    }
  })
}

export async function sendQuote(
  ctx: Ctx,
  eventId: string,
  input: { channel: 'email' | 'whatsapp'; language: 'en' | 'ar' },
): Promise<void> {
  const event = await ctx.tx
    .selectFrom('segments.event')
    .selectAll()
    .where('id', '=', eventId)
    .where('branchId', '=', ctx.branch)
    .forUpdate()
    .executeTakeFirst()
  if (!event) throw notFound('Event')
  if (event.status !== 'quoted' && event.status !== 'accepted') {
    throw conflict('not_quoted', 'There is no open quotation to send')
  }
  const quote = await ctx.tx
    .selectFrom('segments.quote')
    .select('version')
    .where('eventId', '=', eventId)
    .orderBy('version', 'desc')
    .limit(1)
    .executeTakeFirstOrThrow()
  if (!(await canSend(ctx))[input.channel]) {
    throw invalid('send_not_connected', 'This way of sending is not set up yet')
  }
  const recipient = input.channel === 'email' ? event.email : normalisePhone(event.phone ?? '')
  if (!recipient) {
    throw input.channel === 'email'
      ? invalid('client_no_email', 'Add the email of this client first')
      : invalid('client_no_phone', 'Add the phone of this client first')
  }
  // A second tap while the first is still on its way adds nothing.
  const open = await sendsOf(ctx, eventId)
  if (open.some((s) => s.channel === input.channel && s.version === quote.version && s.status === 'queued')) {
    return
  }
  const id = ctx.newId()
  const key = randomBytes(18).toString('base64url')
  const messageId =
    input.channel === 'whatsapp'
      ? await sendQuotationLink(ctx, {
          phone: recipient,
          name: event.clientName,
          link: linkOf(ctx, id, key),
          language: input.language,
          key: id,
        })
      : null
  await ctx.tx
    .insertInto('segments.quoteSend')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      eventId,
      version: quote.version,
      channel: input.channel,
      recipient,
      language: input.language,
      linkHash: hashToken(key),
      sealedKey: input.channel === 'email' ? await ctx.seal(key) : null,
      messageId,
      at: ctx.now.toISOString(),
      sentBy: ctx.actor.name,
    })
    .execute()
  await ctx.audit('segments.quote_sent', {
    entity: 'catering_event',
    entityId: eventId,
    details: { channel: input.channel, version: quote.version },
  })
  await ctx.live('segments', { id: eventId })
}

/** Sends the queued emails, on the server that holds the company's email account. */
export async function sendQueuedQuotes(ctx: Ctx): Promise<void> {
  const mail = await openMail(ctx)
  if (!mail) return
  const due = await ctx.tx
    .selectFrom('segments.quoteSend as s')
    .innerJoin('segments.event as e', 'e.id', 's.eventId')
    .select([
      's.id',
      's.branchId',
      's.recipient',
      's.language',
      's.sealedKey',
      'e.clientName',
      'e.number',
      'e.id as eventId',
    ])
    .where('s.status', '=', 'queued')
    .where('s.channel', '=', 'email')
    .orderBy('s.at')
    .limit(20)
    .forUpdate()
    .skipLocked()
    .execute()
  for (const row of due) {
    const c = ctx.inBranch(row.branchId)
    const company = (await getCompany(c)).name
    const [key = ''] = await ctx.unseal(row.sealedKey ? [row.sealedKey] : [])
    const link = linkOf(c, row.id, key)
    const ar = row.language === 'ar'
    let problem: string | null = null
    try {
      await mail.sender.send({
        to: row.recipient,
        from: mail.from,
        fromName: mail.fromName || company,
        subject: ar ? `عرض سعر ${row.number} من ${company}` : `Quotation ${row.number} from ${company}`,
        text: ar
          ? `مرحباً ${row.clientName}،\n\nيمكنكم الاطلاع على عرض السعر وقبوله هنا:\n${link}\n\n${company}`
          : `Dear ${row.clientName},\n\nYou can read and accept our quotation here:\n${link}\n\n${company}`,
      })
    } catch (error) {
      problem = error instanceof Error ? error.message.slice(0, 200) : 'not_sent'
    }
    await ctx.tx
      .updateTable('segments.quoteSend')
      .set({ status: problem ? 'failed' : 'sent', problem, sealedKey: null })
      .where('id', '=', row.id)
      .execute()
    await ctx.live('segments', { id: row.eventId, branchId: row.branchId })
  }
}

/** Runs for the client who holds the link. A wrong link and one that is gone look the same. */
async function forClient<T>(
  ctx: PublicCtx,
  branchId: string,
  token: string,
  work: (c: Ctx, sent: { eventId: string; version: number }) => Promise<T>,
): Promise<T> {
  const [id = '', key = ''] = token.split('.')
  const row = z.uuid().safeParse(id).success
    ? await withSystem(ctx.services.db, (tx) =>
        tx
          .selectFrom('segments.quoteSend')
          .select(['companyId', 'branchId', 'eventId', 'version', 'linkHash'])
          .where('id', '=', id)
          .executeTakeFirst(),
      )
    : undefined
  if (row?.branchId !== branchId || row.linkHash !== hashToken(key)) {
    throw notFound('Quotation')
  }
  const actor = { ...SYSTEM_ACTOR, kind: 'guest' as const, name: 'Client' }
  return runAs(ctx.services, { companyId: row.companyId, branchId, actor }, (c) => work(c, row))
}

async function clientView(c: Ctx, sent: { eventId: string; version: number }): Promise<ClientQuote> {
  const event = await c.tx
    .selectFrom('segments.event')
    .selectAll()
    .where('id', '=', sent.eventId)
    .executeTakeFirstOrThrow()
  const quotes = await c.tx
    .selectFrom('segments.quote')
    .selectAll()
    .where('eventId', '=', sent.eventId)
    .orderBy('version', 'desc')
    .execute()
  const quote = quotes.find((q) => q.version === sent.version)
  if (!quote) throw notFound('Quotation')
  const branch = await getBranch(c)
  const state: ClientQuote['state'] =
    event.acceptedVersion === sent.version
      ? 'accepted'
      : event.status === 'cancelled' || event.status === 'done'
        ? 'closed'
        : event.acceptedVersion !== null || quotes[0]?.version !== sent.version
          ? 'replaced'
          : quote.validUntil && quote.validUntil < (await tradingDay(c))
            ? 'expired'
            : 'open'
  return {
    company: (await getCompany(c)).name,
    branch: branch.name,
    title: event.title,
    clientName: event.clientName,
    day: event.day,
    startTime: event.startTime,
    place: event.place,
    guests: quote.guests,
    number: event.number,
    version: quote.version,
    lines: (quote.lines as unknown as QuoteLine[]).map((l) => ({
      name: l.name,
      nameAr: l.nameAr ?? null,
      qty: l.qty,
      unitFils: l.unitFils,
    })),
    totalFils: quote.totalFils,
    depositFils: depositDue(quote.totalFils, quote.depositBp),
    validUntil: quote.validUntil,
    note: quote.note,
    state,
    paidFils: await paidOn(c, sent.eventId),
    canPay: state === 'accepted' && (await takesOnline(c)),
  }
}

/** What has been invoiced for the event and not credited back. */
async function paidOn(c: Ctx, eventId: string): Promise<number> {
  const rows = await c.tx
    .selectFrom('segments.eventInvoice')
    .select(['totalFils', 'creditedFils'])
    .where('eventId', '=', eventId)
    .execute()
  return rows.reduce((sum, r) => sum + Number(r.totalFils) - Number(r.creditedFils), 0)
}

/** The client pays the deposit of the quotation they accepted, by the venue's own payment company. */
export const clientPay = (
  ctx: PublicCtx,
  branchId: string,
  token: string,
  input: { language: 'en' | 'ar' },
) =>
  forClient(ctx, branchId, token, async (c, sent) => {
    const view = await clientView(c, sent)
    const due = view.depositFils - view.paidFils
    if (!view.canPay || due <= 0) throw conflict('nothing_to_pay', 'There is nothing to pay now')
    const { payUrl } = await startOnlinePayment(c, {
      purpose: 'deposit',
      reference: sent.eventId,
      amountFils: due,
      tipFils: 0,
      returnPath: `/quote/${branchId}/${token}`,
      language: input.language,
    })
    return { payUrl }
  })

export const clientQuote = (ctx: PublicCtx, branchId: string, token: string) =>
  forClient(ctx, branchId, token, clientView)

export const clientAccept = (ctx: PublicCtx, branchId: string, token: string, input: { name: string }) =>
  forClient(ctx, branchId, token, async (c, sent) => {
    await c.tx.selectFrom('segments.event').select('id').where('id', '=', sent.eventId).forUpdate().execute()
    const before = await clientView(c, sent)
    // Pressing Accept twice is accepting once.
    if (before.state === 'accepted') return before
    if (before.state !== 'open') throw conflict('quote_closed', 'This quotation can no longer be accepted')
    await markAccepted(c, sent.eventId, before, { by: input.name }, input.name)
    await c.notify({
      kind: 'segments.quote_accepted',
      permission: 'segments.catering',
      params: { number: before.number, name: input.name },
      link: `/catering/${sent.eventId}`,
      dedupeKey: `segments.accepted:${sent.eventId}:${sent.version}`,
    })
    return clientView(c, sent)
  })
