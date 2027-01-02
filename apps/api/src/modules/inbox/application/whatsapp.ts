import { SYSTEM_ACTOR } from '../../../platform/actor.ts'
import type { Ctx } from '../../../platform/context.ts'
import { withSystem } from '../../../platform/db.ts'
import { AppError, notFound } from '../../../platform/errors.ts'
import { runAs } from '../../../platform/http.ts'
import type { Services } from '../../../platform/services.ts'
import { asksToStop, languageOf } from '../domain/chat.ts'
import { CHAT } from '../domain/chat-texts.ts'
import { nextDeliveryState } from '../domain/window.ts'
import { sameText } from '../infrastructure/signatures.ts'
import { stableId } from '../infrastructure/stable.ts'
import {
  type IncomingMessage,
  readHook,
  signedByMeta,
  type WhatsAppEvents,
} from '../infrastructure/whatsapp.ts'
import { continueChat } from './chat.ts'
import { providerOf } from './delivery.ts'
import { orderByChat } from './order-chat.ts'
import { queueMessage } from './outbox.ts'
import { type OwnerTurn, ownerTurn, replyTo } from './owner-assistant.ts'
import { accountsOf, inboxSettings } from './settings.ts'
import { addDoNotCall } from './texts.ts'
import { ensureThread } from './threads.ts'

const accountById = (services: Services, id: string) =>
  withSystem(services.db, (tx) =>
    tx
      .selectFrom('inbox.account')
      .select(['companyId', 'forBranchId', 'phoneNumberId', 'sealedAppSecret', 'verifyToken'])
      .where('id', '=', id)
      .where('channel', '=', 'whatsapp')
      .executeTakeFirst(),
  )

/** Meta asks once whether the address is ours, by sending back the token we gave it. */
export async function verifyHook(
  services: Services,
  accountId: string,
  query: { 'hub.mode'?: string; 'hub.verify_token'?: string; 'hub.challenge'?: string },
): Promise<string> {
  const account = await accountById(services, accountId)
  if (!account) throw notFound('WhatsApp number')
  if (query['hub.mode'] !== 'subscribe' || !sameText(query['hub.verify_token'] ?? '', account.verifyToken)) {
    throw new AppError(403, 'bad_token', 'The verify token does not match')
  }
  return query['hub.challenge'] ?? ''
}

async function takeIn(ctx: Ctx, m: IncomingMessage): Promise<OwnerTurn | undefined> {
  // Somebody who works here and linked their number asks the system: none of it joins the guests' conversations.
  const owner = await ownerTurn(ctx, m)
  if (owner) return owner === 'seen' ? undefined : owner
  const id = await stableId(ctx, 'inbox.whatsapp', m.id)
  const threadId = await ensureThread(ctx, m.from, { name: m.name })
  const inserted = await ctx.tx
    .insertInto('inbox.message')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      threadId,
      channel: 'whatsapp',
      direction: 'in',
      kind: m.kind,
      body: m.text,
      at: new Date(Math.min(m.at.getTime(), ctx.now.getTime())).toISOString(),
      status: 'received',
      providerId: m.id,
      mediaRef: m.media?.id ?? null,
    })
    .onConflict((c) => c.doNothing())
    .returning('id')
    .executeTakeFirst()
  // Meta repeats a message until it is acknowledged. The second time nothing happens.
  if (!inserted) return
  await ctx.live('inbox', { id: threadId })
  const thread = await ctx.tx
    .selectFrom('inbox.thread')
    .select(['id', 'phone', 'name'])
    .where('id', '=', threadId)
    .executeTakeFirstOrThrow()
  if (asksToStop(m.text)) {
    await addDoNotCall(ctx, [m.from], 'asked')
    await queueMessage(ctx, {
      threadId,
      channel: 'whatsapp',
      kind: 'auto',
      body: CHAT[languageOf(m.text)].off_list,
    })
    return
  }
  const settings = await inboxSettings(ctx)
  const said = { text: m.text, button: m.button }
  if (settings.chatOrdering && (await orderByChat(ctx, thread, said))) return
  if (!settings.chatBooking) return
  await continueChat(ctx, thread, { text: m.text, button: m.button })
}

export async function takeInWhatsApp(ctx: Ctx, events: WhatsAppEvents): Promise<OwnerTurn[]> {
  const owners: OwnerTurn[] = []
  for (const message of events.messages) {
    const owner = await takeIn(ctx, message)
    if (owner) owners.push(owner)
  }
  for (const report of events.statuses) {
    const row = await ctx.tx
      .selectFrom('inbox.message')
      .select(['id', 'status', 'threadId'])
      .where('branchId', '=', ctx.branch)
      .where('providerId', '=', report.id)
      .where('direction', '=', 'out')
      .forUpdate()
      .executeTakeFirst()
    const next = row && nextDeliveryState(row.status, report.status)
    if (!row || !next) continue
    await ctx.tx
      .updateTable('inbox.message')
      .set({ status: next, problem: next === 'failed' ? `provider:${report.code ?? 'unknown'}` : null })
      .where('id', '=', row.id)
      .execute()
    await ctx.live('inbox', { id: row.threadId })
  }
  return owners
}

/** A delivery of Meta to our webhook: checked with the app secret before a byte of it is believed. */
export async function whatsappWebhook(
  services: Services,
  accountId: string,
  request: { headers: Record<string, unknown>; body: Buffer },
): Promise<void> {
  const account = await accountById(services, accountId)
  if (!account) throw notFound('WhatsApp number')
  const who = { companyId: account.companyId, branchId: account.forBranchId, actor: SYSTEM_ACTOR }
  const owners = await runAs(services, who, async (ctx) => {
    const [secret] = account.sealedAppSecret ? await ctx.unseal([account.sealedAppSecret]) : []
    if (!secret || !signedByMeta(request.body, request.headers['x-hub-signature-256'], secret)) {
      throw new AppError(401, 'bad_signature', 'This request is not signed by Meta for this number')
    }
    let body: unknown
    try {
      body = JSON.parse(request.body.toString('utf8'))
    } catch {
      throw new AppError(400, 'bad_request', 'The body is not JSON')
    }
    return takeInWhatsApp(ctx, readHook(body, account.phoneNumberId))
  })
  for (const turn of owners) {
    const text = await replyTo(services, who, turn)
    const provider = await runAs(services, who, async (ctx) => {
      const own = (await accountsOf(ctx, ctx.branch)).find((a) => a.channel === 'whatsapp')
      return own ? providerOf(ctx, own) : null
    })
    // They wrote a moment ago, so free text is allowed. A reply that is lost is asked for again by them.
    await provider?.send({ to: turn.phone, text }).catch(() => {})
  }
}
