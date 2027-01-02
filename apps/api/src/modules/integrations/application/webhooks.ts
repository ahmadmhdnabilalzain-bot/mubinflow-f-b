import type { Webhook, WebhookDelivery, WebhookEvent, WebhookInput } from '@mubinflow/contracts'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { invalid, notFound } from '../../../platform/errors.ts'
import { checkAddressAndName, RefusedAddress } from '../../../platform/outside.ts'
import { getBranch } from '../../identity/index.ts'
import { newSigningSecret } from '../domain/signing.ts'

const MOST_WEBHOOKS = 20

const live = (ctx: Ctx) =>
  ctx.tx.selectFrom('integrations.webhook').selectAll().where('removedAt', 'is', null)

export async function listWebhooks(ctx: Ctx): Promise<Webhook[]> {
  const rows = await live(ctx).orderBy('createdAt').execute()
  return rows.map((r) => ({
    id: r.id,
    branchId: r.branchId,
    url: r.url,
    events: r.events as WebhookEvent[],
    active: r.active,
  }))
}

async function checkAddress(url: string) {
  await checkAddressAndName(url).catch((error) => {
    if (!(error instanceof RefusedAddress)) throw error
    throw invalid('address_refused', 'This web address is not allowed')
  })
}

export async function createWebhook(ctx: Ctx, input: z.output<typeof WebhookInput>) {
  await getBranch(ctx, input.branchId)
  await checkAddress(input.url)
  await ctx.lock('integrations.webhooks')
  if ((await listWebhooks(ctx)).length >= MOST_WEBHOOKS) {
    throw invalid('too_many_webhooks', 'Remove an address that is no longer used first')
  }
  const id = ctx.newId()
  const secret = newSigningSecret()
  await ctx.tx
    .insertInto('integrations.webhook')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: input.branchId,
      url: input.url,
      events: [...new Set(input.events)],
      secretSealed: await ctx.seal(secret),
      active: input.active,
      removedAt: null,
    })
    .execute()
  await ctx.audit('integrations.webhook_saved', {
    entity: 'webhook',
    entityId: id,
    details: { url: input.url },
  })
  return { id, secret }
}

export async function updateWebhook(ctx: Ctx, id: string, input: z.output<typeof WebhookInput>) {
  await getBranch(ctx, input.branchId)
  await checkAddress(input.url)
  const row = await ctx.tx
    .updateTable('integrations.webhook')
    .set({
      branchId: input.branchId,
      url: input.url,
      events: [...new Set(input.events)],
      active: input.active,
    })
    .where('id', '=', id)
    .where('removedAt', 'is', null)
    .returning('id')
    .executeTakeFirst()
  if (!row) throw notFound('Address')
  await ctx.audit('integrations.webhook_saved', {
    entity: 'webhook',
    entityId: id,
    details: { url: input.url },
  })
  return { ok: true as const }
}

export async function removeWebhook(ctx: Ctx, id: string) {
  const row = await ctx.tx
    .updateTable('integrations.webhook')
    .set({ removedAt: ctx.now.toISOString(), active: false })
    .where('id', '=', id)
    .where('removedAt', 'is', null)
    .returning('url')
    .executeTakeFirst()
  if (!row) throw notFound('Address')
  await ctx.audit('integrations.webhook_removed', {
    entity: 'webhook',
    entityId: id,
    details: { url: row.url },
  })
  return { ok: true as const }
}

/** Puts a message in the queue of one address. The same source is queued once. */
async function enqueue(
  ctx: Ctx,
  webhook: { id: string; branchId: string },
  event: string,
  sourceId: string,
  data: Record<string, unknown>,
) {
  const id = ctx.newId()
  await ctx.tx
    .insertInto('integrations.delivery')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: webhook.branchId,
      webhookId: webhook.id,
      sourceId,
      event,
      body: json({ id, event, at: ctx.now.toISOString(), branchId: webhook.branchId, data }),
      state: 'waiting',
      attempts: 0,
      nextAttemptAt: ctx.now.toISOString(),
      responseCode: null,
      queuedAt: ctx.now.toISOString(),
    })
    .onConflict((c) => c.columns(['webhookId', 'sourceId']).doNothing())
    .execute()
}

/** Called for each event of the system: queues it for every address of that branch that asked for it. */
export async function announce(
  ctx: Ctx,
  event: WebhookEvent,
  branchId: string,
  sourceId: string,
  data: Record<string, unknown>,
): Promise<void> {
  const hooks = await live(ctx).where('branchId', '=', branchId).where('active', '=', true).execute()
  for (const hook of hooks) {
    if (hook.events.includes(event)) await enqueue(ctx, hook, event, sourceId, data)
  }
}

export async function testWebhook(ctx: Ctx, id: string) {
  const hook = await live(ctx).where('id', '=', id).executeTakeFirst()
  if (!hook) throw notFound('Address')
  await enqueue(ctx, hook, 'ping', ctx.newId(), { message: 'A test message from MubinFlow' })
  return { ok: true as const }
}

export async function deliveries(ctx: Ctx): Promise<WebhookDelivery[]> {
  const rows = await ctx.tx
    .selectFrom('integrations.delivery')
    .select(['id', 'webhookId', 'event', 'queuedAt', 'state', 'attempts', 'responseCode'])
    .orderBy('queuedAt', 'desc')
    .orderBy('id', 'desc')
    .limit(100)
    .execute()
  return rows.map(({ queuedAt, ...r }) => ({
    ...r,
    at: queuedAt,
    state: r.state as WebhookDelivery['state'],
  }))
}

export async function sendAgain(ctx: Ctx, id: string) {
  const row = await ctx.tx
    .updateTable('integrations.delivery')
    .set({ state: 'waiting', attempts: 0, nextAttemptAt: ctx.now.toISOString() })
    .where('id', '=', id)
    .returning('id')
    .executeTakeFirst()
  if (!row) throw notFound('Message')
  return { ok: true as const }
}
