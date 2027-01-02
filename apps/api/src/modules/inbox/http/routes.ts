import { inboxApi } from '@mubinflow/contracts'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Implement } from '../../../platform/http.ts'
import type { Services } from '../../../platform/services.ts'
import { assistantSettings, saveAssistant, voiceWebhook } from '../application/assistant.ts'
import { phoneWebhook, ringingCalls, setCall, typedCall } from '../application/calls.ts'
import { reply, retry, threadDetail } from '../application/conversation.ts'
import { myAssistant, newLinkCode, unlinkMine } from '../application/owner-assistant.ts'
import {
  addLine,
  connectedChannels,
  inboxSettings,
  listAccounts,
  listLines,
  removeAccount,
  removeLine,
  saveAccount,
  saveInboxSettings,
} from '../application/settings.ts'
import {
  addDoNotCall,
  deleteReply,
  listDoNotCall,
  listReplies,
  listTexts,
  removeDoNotCall,
  resetText,
  saveReply,
  saveText,
} from '../application/texts.ts'
import {
  addNote,
  colleagues,
  handleThread,
  listThreads,
  markRead,
  startThread,
  unreadCount,
} from '../application/threads.ts'
import { verifyHook, whatsappWebhook } from '../application/whatsapp.ts'

const ok = { ok: true as const }

export function inboxRoutes(implement: Implement): void {
  implement(inboxApi.threads, async (ctx, { query }) => ({
    ...(await listThreads(ctx, query)),
    channels: await connectedChannels(ctx),
  }))
  implement(inboxApi.assistant, (ctx) => assistantSettings(ctx))
  implement(inboxApi.saveAssistant, async (ctx, { body }) => {
    await saveAssistant(ctx, body)
    return ok
  })
  implement(inboxApi.myAssistant, (ctx) => myAssistant(ctx))
  implement(inboxApi.linkMyAssistant, (ctx) => newLinkCode(ctx))
  implement(inboxApi.unlinkMyAssistant, async (ctx) => {
    await unlinkMine(ctx)
    return ok
  })
  implement(inboxApi.unread, async (ctx) => ({ count: await unreadCount(ctx) }))
  implement(inboxApi.thread, (ctx, { params }) => threadDetail(ctx, params.id))
  implement(inboxApi.start, (ctx, { body }) => startThread(ctx, body))
  implement(inboxApi.markRead, async (ctx, { params }) => {
    await markRead(ctx, params.id)
    return ok
  })
  implement(inboxApi.reply, (ctx, { params, body }) => reply(ctx, params.id, body))
  implement(inboxApi.retry, async (ctx, { params }) => {
    await retry(ctx, params.id)
    return ok
  })
  implement(inboxApi.note, async (ctx, { params, body }) => {
    await addNote(ctx, params.id, body.text)
    return ok
  })
  implement(inboxApi.handle, async (ctx, { params, body }) => {
    await handleThread(ctx, params.id, body)
    return ok
  })
  implement(inboxApi.colleagues, (ctx) => colleagues(ctx))

  implement(inboxApi.ringing, (ctx) => ringingCalls(ctx))
  implement(inboxApi.incomingCall, (ctx, { body }) => typedCall(ctx, body))
  implement(inboxApi.setCall, async (ctx, { params, body }) => {
    await setCall(ctx, params.id, body.status)
    return ok
  })

  implement(inboxApi.replies, (ctx) => listReplies(ctx))
  implement(inboxApi.saveReply, async (ctx, { params, body }) => {
    await saveReply(ctx, params.id, body)
    return ok
  })
  implement(inboxApi.deleteReply, async (ctx, { params }) => {
    await deleteReply(ctx, params.id)
    return ok
  })
  implement(inboxApi.texts, (ctx) => listTexts(ctx))
  implement(inboxApi.saveText, async (ctx, { params, body }) => {
    await saveText(ctx, params.kind, body)
    return ok
  })
  implement(inboxApi.resetText, async (ctx, { params }) => {
    await resetText(ctx, params.kind)
    return ok
  })

  implement(inboxApi.settings, async (ctx) => ({
    settings: await inboxSettings(ctx),
    channels: await connectedChannels(ctx),
    lines: await listLines(ctx),
  }))
  implement(inboxApi.saveSettings, async (ctx, { body }) => {
    await saveInboxSettings(ctx, body)
    return ok
  })
  implement(inboxApi.addLine, (ctx, { body }) => addLine(ctx, body))
  implement(inboxApi.removeLine, async (ctx, { params }) => {
    await removeLine(ctx, params.id)
    return ok
  })
  implement(inboxApi.accounts, (ctx, { params }) => listAccounts(ctx, params.branchId))
  implement(inboxApi.saveAccount, async (ctx, { params, body }) => {
    await saveAccount(ctx, params.branchId, body)
    return ok
  })
  implement(inboxApi.removeAccount, async (ctx, { params }) => {
    await removeAccount(ctx, params.branchId, params.channel)
    return ok
  })
  implement(inboxApi.doNotCall, (ctx) => listDoNotCall(ctx))
  implement(inboxApi.addDoNotCall, (ctx, { body }) => addDoNotCall(ctx, body.numbers, body.source))
  implement(inboxApi.removeDoNotCall, async (ctx, { params }) => {
    await removeDoNotCall(ctx, params.number)
    return ok
  })
}

const IdPath = z.object({ id: z.uuid() })
const LIMIT = { config: { rateLimit: { max: 600, timeWindow: '1 minute' } }, bodyLimit: 512 * 1024 }

/** The two doors for outside systems. Both check a signature over the bytes as they arrived. */
export function inboxWebhooks(app: FastifyInstance, services: Services): void {
  // The signature is over the raw bytes, so nothing may parse them first.
  app.removeAllContentTypeParsers()
  app.addContentTypeParser('*', { parseAs: 'buffer' }, (_request, body, done) => done(null, body))
  const raw = (body: unknown) => (Buffer.isBuffer(body) ? body : Buffer.alloc(0))

  app.get('/inbox/whatsapp/:id', async (request, reply) => {
    const challenge = await verifyHook(services, IdPath.parse(request.params).id, request.query as never)
    return reply.type('text/plain').send(challenge)
  })
  app.post('/inbox/whatsapp/:id', LIMIT, async (request) => {
    await whatsappWebhook(services, IdPath.parse(request.params).id, {
      headers: request.headers,
      body: raw(request.body),
    })
    return ok
  })
  app.post('/inbox/voice/:id', LIMIT, async (request, reply) => {
    const answer = await voiceWebhook(services, IdPath.parse(request.params).id, {
      headers: request.headers,
      body: raw(request.body),
    })
    return reply.type(answer.contentType).send(answer.body)
  })
  app.post('/inbox/phone/:id', LIMIT, async (request) => {
    await phoneWebhook(services, IdPath.parse(request.params).id, {
      headers: request.headers,
      body: raw(request.body),
    })
    return ok
  })
}
