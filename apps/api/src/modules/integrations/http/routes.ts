import { integrationsApi as api } from '@mubinflow/contracts'
import type { Implement } from '../../../platform/http.ts'
import { createKey, listKeys, revokeKey } from '../application/keys.ts'
import {
  createWebhook,
  deliveries,
  listWebhooks,
  removeWebhook,
  sendAgain,
  testWebhook,
  updateWebhook,
} from '../application/webhooks.ts'

export function integrationsRoutes(implement: Implement): void {
  implement(api.keys, (ctx) => listKeys(ctx))
  implement(api.createKey, (ctx, { body }) => createKey(ctx, body))
  implement(api.revokeKey, (ctx, { params }) => revokeKey(ctx, params.id))
  implement(api.webhooks, (ctx) => listWebhooks(ctx))
  implement(api.createWebhook, (ctx, { body }) => createWebhook(ctx, body))
  implement(api.updateWebhook, (ctx, { params, body }) => updateWebhook(ctx, params.id, body))
  implement(api.removeWebhook, (ctx, { params }) => removeWebhook(ctx, params.id))
  implement(api.testWebhook, (ctx, { params }) => testWebhook(ctx, params.id))
  implement(api.deliveries, (ctx) => deliveries(ctx))
  implement(api.sendAgain, (ctx, { params }) => sendAgain(ctx, params.id))
}
