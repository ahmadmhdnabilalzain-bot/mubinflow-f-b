import { callOutside } from '../../../platform/outside.ts'
import type { Services } from '../../../platform/services.ts'

/** Posts one message. Returns the HTTP status. Tests replace it. */
export type WebhookTransport = (url: string, headers: Record<string, string>, body: string) => Promise<number>

const transports = new WeakMap<Services, WebhookTransport>()
export const setWebhookTransport = (services: Services, transport: WebhookTransport) => {
  transports.set(services, transport)
}

// callOutside: https, public addresses only, checked when the connection is made, and no redirects.
const overTheWire: WebhookTransport = async (url, headers, body) =>
  (await callOutside(url, { method: 'POST', headers, body, timeoutMs: 10_000 })).status

export const webhookTransport = (services: Services) => transports.get(services) ?? overTheWire
