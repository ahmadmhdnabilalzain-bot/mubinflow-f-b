import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'

/** Public contract of the payments module: endpoints, schemas and types. */

export const GATEWAY_PROVIDERS = ['ziina', 'stripe', 'test'] as const
export const GatewayProvider = z.enum(GATEWAY_PROVIDERS)
export type GatewayProvider = z.infer<typeof GatewayProvider>

export const OnlinePaymentState = z.enum(['waiting', 'paid', 'failed', 'in_doubt'])
export type OnlinePaymentState = z.infer<typeof OnlinePaymentState>

export const GatewaySettings = z.object({
  /** Null: guests cannot pay online. */
  provider: GatewayProvider.nullable(),
  /** The gateway's own practice mode: no money moves. */
  testMode: z.boolean(),
  /** The last characters of the stored key, to recognise it. The key itself is never shown again. */
  keyHint: z.string().nullable(),
  hasWebhookSecret: z.boolean(),
  /** To be entered at the gateway. Null until a gateway is saved. */
  webhookUrl: z.string().nullable(),
  /** What is still needed before it works. */
  missing: z.array(z.enum(['secret_key', 'webhook_secret'])),
  /** The built-in practice gateway is not offered on a live system. */
  testAvailable: z.boolean(),
})
export type GatewaySettings = z.infer<typeof GatewaySettings>

export const GatewayInput = z.object({
  provider: GatewayProvider.nullable(),
  testMode: z.boolean().default(false),
  /** Empty keeps the stored one. */
  secretKey: z.string().trim().max(300).optional(),
  webhookSecret: z.string().trim().max(300).optional(),
})
export type GatewayInput = z.input<typeof GatewayInput>

export const paymentsApi = {
  gateway: endpoint({
    method: 'GET',
    path: '/payments/gateway',
    summary: 'The online payment account',
    access: 'payments.manage',
    response: GatewaySettings,
  }),
  saveGateway: endpoint({
    method: 'PUT',
    path: '/payments/gateway',
    summary: 'Connect or change the online payment account',
    access: 'payments.manage',
    only: 'cloud',
    secret: true,
    body: GatewayInput,
    response: GatewaySettings,
  }),
}
