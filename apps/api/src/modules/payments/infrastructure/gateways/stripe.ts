import { paidWith } from '../card.ts'
import {
  BadSignature,
  callGateway,
  type Fetch,
  type GatewayCompany,
  GatewayRefused,
  type GatewayStatus,
  GatewayUnreachable,
  type PaymentGateway,
} from '../gateway.ts'
import { hmacHex, sameSignature } from '../signature.ts'

const BASE = 'https://api.stripe.com/v1'
/** How far the time in a signature may be from ours, as Stripe's own libraries allow. */
const TOLERANCE_SECONDS = 300

interface Session {
  client_reference_id?: string
  id?: string
  url?: string
  status?: 'open' | 'complete' | 'expired'
  payment_status?: 'paid' | 'unpaid' | 'no_payment_required'
  payment_intent?: string | null
  amount_total?: number
  currency?: string
}

const statusOf = (session: Session): GatewayStatus => ({
  state: session.payment_status === 'paid' ? 'paid' : session.status === 'expired' ? 'failed' : 'pending',
  amountFils: typeof session.amount_total === 'number' ? session.amount_total : null,
  ...(session.currency ? { currency: session.currency.toUpperCase() } : {}),
  ...(session.client_reference_id ? { reference: session.client_reference_id } : {}),
})

interface PaidIntent {
  latest_charge?: { payment_method_details?: { card?: { brand?: string; country?: string } } } | string | null
}

/**
 * Stripe Checkout (docs.stripe.com/api/checkout/sessions). AED has two decimals there, so amounts are fils. Written
 * from the documentation and the types of Stripe's library, never run against the real service.
 */
export function stripeGateway(key: string, send: Fetch = fetch, webhookSecret = ''): PaymentGateway {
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

  /** The card is on the charge. Not getting it leaves a paid session paid. */
  const withCard = async (found: Session): Promise<GatewayStatus> => {
    const answer = statusOf(found)
    if (answer.state !== 'paid' || !found.payment_intent) return answer
    try {
      const { latest_charge: charge } = (await call(
        'GET',
        `/payment_intents/${encodeURIComponent(found.payment_intent)}?expand[]=latest_charge`,
      )) as PaidIntent
      const card = typeof charge === 'object' ? charge?.payment_method_details?.card : undefined
      return paidWith(answer, card?.brand, card?.country)
    } catch (error) {
      if (!(error instanceof GatewayRefused || error instanceof GatewayUnreachable)) throw error
      return answer
    }
  }

  return {
    async check() {
      await call('GET', '/balance')
    },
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
      return withCard(await session(ref))
    },
    async cancel(ref) {
      try {
        return statusOf(
          (await call('POST', `/checkout/sessions/${encodeURIComponent(ref)}/expire`, {})) as Session,
        )
      } catch (error) {
        // Only an open session can be expired: ask what happened to it instead.
        if (!(error instanceof GatewayRefused)) throw error
        return withCard(await session(ref))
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
    readCallback({ rawBody, headers }, now) {
      const secret = webhookSecret
      if (!secret) throw new BadSignature()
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

const company: GatewayCompany = {
  id: 'stripe',
  name: { en: 'Stripe', ar: 'سترايب' },
  kind: 'card',
  fields: [
    {
      key: 'secretKey',
      shape: '(sk|rk)_(test|live)_\\w+',
      label: { en: 'Secret key', ar: 'المفتاح السري' },
      hint: { en: 'Stripe dashboard: Developers, API keys', ar: 'لوحة سترايب: Developers ثم API keys' },
      secret: true,
      need: 'pay',
    },
    {
      key: 'webhookSecret',
      shape: 'whsec_\\w+',
      label: { en: 'Webhook signing secret', ar: 'مفتاح توقيع الإشعارات' },
      hint: {
        en: 'Shown when you add our address under Developers, Webhooks',
        ar: 'يظهر عند إضافة عنواننا في Developers ثم Webhooks',
      },
      secret: true,
      need: 'callback',
    },
  ],
  addresses: { test: BASE, live: BASE },
  can: {
    hostedPage: true,
    refunds: 'full_and_part',
    repeatableRefunds: true,
    holdAndCapture: true,
    wallets: ['apple_pay', 'google_pay'],
    payByLink: true,
    news: 'webhook',
    webhookByHand: true,
    payLater: false,
  },
  cardOnlyWhenAsked: true,
  confirmed: false,
  sources: [
    'https://docs.stripe.com/api/checkout/sessions and the stripe npm package, read 2027-01-01',
    'latest_charge.payment_method_details.card.brand and .country: stripe npm 23.4.0 types (Charges.d.ts, PaymentIntents), seen 2027-01-02',
  ],
  connect: ({ values }, { send }) => stripeGateway(values.secretKey ?? '', send, values.webhookSecret),
}
export default company
