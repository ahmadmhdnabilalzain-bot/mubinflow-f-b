import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IdParams, IsoDateTime, Name, Ok } from '../shared/fields.ts'
import { ApiScope } from './v1.ts'

export * from './v1.ts'

/** Keys and webhooks, as the settings screen handles them. */

export const ApiKey = z.object({
  id: Id,
  name: z.string(),
  branchId: Id,
  /** The start of the key, to tell one from another. */
  hint: z.string(),
  scopes: z.array(ApiScope),
  sandbox: z.boolean(),
  expiresAt: IsoDateTime.nullable(),
  lastUsedAt: IsoDateTime.nullable(),
  revokedAt: IsoDateTime.nullable(),
  createdAt: IsoDateTime,
  createdBy: z.string(),
})
export type ApiKey = z.infer<typeof ApiKey>

export const ApiKeyInput = z.object({
  name: Name,
  branchId: Id,
  scopes: z.array(ApiScope).min(1),
  sandbox: z.boolean().default(false),
  expiresAt: IsoDateTime.nullable(),
})
export type ApiKeyInput = z.input<typeof ApiKeyInput>

export const WEBHOOK_EVENTS = [
  'order.sent',
  'order.closed',
  'order.cancelled',
  'invoice.issued',
  'credit_note.issued',
  'payment.captured',
  'payment.refunded',
  'stock.low',
] as const
export const WebhookEvent = z.enum(WEBHOOK_EVENTS)
export type WebhookEvent = z.infer<typeof WebhookEvent>

export const Webhook = z.object({
  id: Id,
  branchId: Id,
  url: z.string(),
  events: z.array(WebhookEvent),
  active: z.boolean(),
})
export type Webhook = z.infer<typeof Webhook>

export const WebhookInput = z.object({
  branchId: Id,
  url: z.string().trim().max(500),
  events: z.array(WebhookEvent).min(1),
  active: z.boolean().default(true),
})
export type WebhookInput = z.input<typeof WebhookInput>

export const WebhookDelivery = z.object({
  id: Id,
  webhookId: Id,
  event: z.string(),
  at: IsoDateTime,
  state: z.enum(['waiting', 'delivered', 'failed']),
  attempts: z.int(),
  /** What the address answered last. Null: it could not be reached. */
  responseCode: z.int().nullable(),
})
export type WebhookDelivery = z.infer<typeof WebhookDelivery>

const manage = { access: 'integrations.manage', only: 'cloud', wholeCompany: true } as const

export const integrationsApi = {
  keys: endpoint({
    method: 'GET',
    path: '/integrations/keys',
    summary: 'Keys given to other software',
    ...manage,
    response: z.array(ApiKey),
  }),
  createKey: endpoint({
    method: 'POST',
    path: '/integrations/keys',
    summary: 'Make a key. It is shown this once',
    ...manage,
    secret: true,
    body: ApiKeyInput,
    response: z.object({ id: Id, key: z.string() }),
  }),
  revokeKey: endpoint({
    method: 'DELETE',
    path: '/integrations/keys/:id',
    summary: 'Stop a key from working',
    ...manage,
    params: IdParams,
    response: Ok,
  }),
  webhooks: endpoint({
    method: 'GET',
    path: '/integrations/webhooks',
    summary: 'Addresses that are told what happens',
    ...manage,
    response: z.array(Webhook),
  }),
  createWebhook: endpoint({
    method: 'POST',
    path: '/integrations/webhooks',
    summary: 'Tell an address what happens. Its signing secret is shown this once',
    ...manage,
    secret: true,
    body: WebhookInput,
    response: z.object({ id: Id, secret: z.string() }),
  }),
  updateWebhook: endpoint({
    method: 'PUT',
    path: '/integrations/webhooks/:id',
    summary: 'Change what an address is told, or pause it',
    ...manage,
    params: IdParams,
    body: WebhookInput,
    response: Ok,
  }),
  removeWebhook: endpoint({
    method: 'DELETE',
    path: '/integrations/webhooks/:id',
    summary: 'Stop telling an address',
    ...manage,
    params: IdParams,
    response: Ok,
  }),
  testWebhook: endpoint({
    method: 'POST',
    path: '/integrations/webhooks/:id/test',
    summary: 'Send a test message',
    ...manage,
    params: IdParams,
    response: Ok,
  }),
  deliveries: endpoint({
    method: 'GET',
    path: '/integrations/deliveries',
    summary: 'What was sent lately, and what came of it',
    ...manage,
    response: z.array(WebhookDelivery),
  }),
  sendAgain: endpoint({
    method: 'POST',
    path: '/integrations/deliveries/:id/send',
    summary: 'Send a message again',
    ...manage,
    params: IdParams,
    response: Ok,
  }),
}
