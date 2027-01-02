import {
  BadSignature,
  callGateway,
  type Fetch,
  GatewayRefused,
  type GatewayStatus,
  type PaymentGateway,
} from './gateway.ts'
import { hmacHex, sameSignature } from './signature.ts'

const BASE = 'https://api.stripe.com/v1'
/** How far the time in a signature may be from ours, as Stripe's own libraries allow. */
const TOLERANCE_SECONDS = 300

interface Session {
  id?: string
  url?: string
  status?: 'open' | 'complete' | 'expired'
  payment_status?: 'paid' | 'unpaid' | 'no_payment_required'
  payment_intent?: string | null
  amount_total?: number
}

const statusOf = (session: Session): GatewayStatus => ({
  state: session.payment_status === 'paid' ? 'paid' : session.status === 'expired' ? 'failed' : 'pending',
  amountFils: typeof session.amount_total === 'number' ? session.amount_total : null,
})

/**
 * Stripe Checkout (docs.stripe.com/api/checkout/sessions). AED has two decimals there, so amounts are fils. Written
 * from the documentation and the types of Stripe's library, never run against the real service.
 */
export function stripeGateway(key: string, send: Fetch = fetch): PaymentGateway {
  const call = (method: string, path: string, form?: Record<string, string>, idempotencyKey?: string) =>
    callGateway(send, `${BASE}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${key}`,
        ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
        ...(idempotencyKey ? { 'idempotency-key': idempotencyKey } : {}),
      },
      ...(form ? { body: new URLSearchParams(form).toString() } : {}),
    })
  const session = async (ref: string) =>
    (await call('GET', `/checkout/sessions/${encodeURIComponent(ref)}`)) as Session

  return {
    name: 'stripe',
    async createPayment(input) {
      const line = (index: number, name: string, fils: number) => ({
        [`line_items[${index}][quantity]`]: '1',
        [`line_items[${index}][price_data][currency]`]: 'aed',
        [`line_items[${index}][price_data][unit_amount]`]: String(fils),
        [`line_items[${index}][price_data][product_data][name]`]: name,
      })
      const created = (await call(
        'POST',
        '/checkout/sessions',
        {
          mode: 'payment',
          success_url: input.successUrl,
          cancel_url: input.cancelUrl,
          locale: input.language,
          client_reference_id: input.paymentId,
          // Stripe takes 30 minutes to 24 hours.
          expires_at: String(Math.ceil(input.expiresAt.getTime() / 1000)),
          ...line(0, input.description, input.amountFils - input.tipFils),
          ...(input.tipFils > 0 ? line(1, input.language === 'ar' ? 'إكرامية' : 'Tip', input.tipFils) : {}),
        },
        input.paymentId,
      )) as Session
      if (!created.id || !created.url) throw new GatewayRefused('Stripe did not give a payment page')
      return { ref: created.id, payUrl: created.url }
    },
    async status(ref) {
      return statusOf(await session(ref))
    },
    async cancel(ref) {
      try {
        return statusOf(
          (await call('POST', `/checkout/sessions/${encodeURIComponent(ref)}/expire`, {})) as Session,
        )
      } catch (error) {
        // Only an open session can be expired: ask what happened to it instead.
        if (!(error instanceof GatewayRefused)) throw error
        return statusOf(await session(ref))
      }
    },
    async refund({ ref, refundId, amountFils }) {
      const paid = await session(ref)
      if (!paid.payment_intent) throw new GatewayRefused('This session was not paid')
      const answer = (await call(
        'POST',
        '/refunds',
        { payment_intent: paid.payment_intent, amount: String(amountFils) },
        refundId,
      )) as { id?: string; status?: string }
      const failed = answer.status === 'failed' || answer.status === 'canceled'
      return { state: failed ? 'failed' : 'done', ref: answer.id ?? refundId }
    },
    readWebhook(rawBody, headers, secret, now) {
      const header = headers['stripe-signature']
      if (typeof header !== 'string') throw new BadSignature()
      const parts = header.split(',').map((p) => p.split('='))
      const time = Number(parts.find(([k]) => k === 't')?.[1])
      const expected = hmacHex(secret, `${time}.${rawBody}`)
      if (
        !Number.isFinite(time) ||
        Math.abs(now.getTime() / 1000 - time) > TOLERANCE_SECONDS ||
        !parts.some(([k, v]) => k === 'v1' && sameSignature(v ?? '', expected))
      ) {
        throw new BadSignature()
      }
      const event = JSON.parse(rawBody) as { id: string; type: string; data: { object: Session } }
      if (!event.type.startsWith('checkout.session.') || !event.data.object.id) return null
      const object = event.data.object
      const status =
        event.type === 'checkout.session.async_payment_failed'
          ? { ...statusOf(object), state: 'failed' as const }
          : statusOf(object)
      return { eventId: event.id, ref: object.id as string, ...status }
    },
  }
}
