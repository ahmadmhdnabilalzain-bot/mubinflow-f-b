import {
  BadSignature,
  callGateway,
  type Fetch,
  type GatewayCompany,
  GatewayRefused,
  type GatewayStatus,
  type PaymentGateway,
  readNothing,
} from '../gateway.ts'
import { hmacHex, sameSignature } from '../signature.ts'

const BASE = 'https://api-v2.ziina.com/api'

interface Intent {
  id?: string
  status?: string
  amount?: number
  redirect_url?: string
  currency_code?: string
}

const STATE: Record<string, GatewayStatus['state']> = {
  completed: 'paid',
  failed: 'failed',
  canceled: 'failed',
}

const statusOf = (intent: Intent): GatewayStatus => ({
  state: STATE[intent.status ?? ''] ?? 'pending',
  amountFils: typeof intent.amount === 'number' ? intent.amount : null,
  ...(intent.currency_code ? { currency: intent.currency_code } : {}),
})

/**
 * Ziina's payment intents (docs.ziina.com/api-reference). Written from the documentation, never run against the real
 * service. testMode asks Ziina to move no money.
 */
export function ziinaGateway(
  key: string,
  testMode: boolean,
  send: Fetch = fetch,
  webhookSecret = '',
): PaymentGateway {
  const call = (method: string, path: string, body?: unknown) =>
    callGateway(send, `${BASE}${path}`, {
      method,
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
  const intent = async (ref: string) =>
    (await call('GET', `/payment_intent/${encodeURIComponent(ref)}`)) as Intent

  return {
    check: () => readNothing(() => intent('00000000-0000-0000-0000-000000000000')),
    async createPayment(input) {
      const created = (await call('POST', '/payment_intent', {
        // One amount, tip included: we keep the split ourselves.
        amount: input.amountFils,
        currency_code: 'AED',
        message: input.description,
        success_url: input.successUrl,
        cancel_url: input.cancelUrl,
        failure_url: input.cancelUrl,
        expiry: String(input.expiresAt.getTime()),
        test: testMode,
      })) as Intent
      if (!created.id || !created.redirect_url) throw new GatewayRefused('Ziina did not give a payment page')
      return { ref: created.id, payUrl: created.redirect_url }
    },
    async status(ref) {
      return statusOf(await intent(ref))
    },
    async cancel(ref) {
      // Ziina offers no call that cancels an intent: it runs out by itself at its expiry.
      return statusOf(await intent(ref))
    },
    async refund({ ref, refundId, amountFils }) {
      const answer = (await call('POST', '/refund', {
        // Ziina takes our id for the refund, so sending it again pays nothing twice.
        id: refundId,
        payment_intent_id: ref,
        amount: amountFils,
        currency_code: 'AED',
        test: testMode,
      })) as Intent
      return { state: answer.status === 'failed' ? 'failed' : 'done', ref: answer.id ?? refundId }
    },
    readCallback({ rawBody, headers }) {
      const secret = webhookSecret
      if (!secret) throw new BadSignature()
      const signature = headers['x-hmac-signature']
      if (
        typeof signature !== 'string' ||
        !sameSignature(signature.toLowerCase(), hmacHex(secret, rawBody))
      ) {
        throw new BadSignature()
      }
      const message = JSON.parse(rawBody) as { event?: string; data?: Intent }
      if (message.event !== 'payment_intent.status.updated' || !message.data?.id) return null
      return {
        ref: message.data.id,
        // Ziina sends no id of the message: one state of one intent is one piece of news.
        eventId: `${message.data.id}:${message.data.status}`,
        ...statusOf(message.data),
      }
    },
  }
}

const company: GatewayCompany = {
  id: 'ziina',
  name: { en: 'Ziina', ar: 'زينة' },
  kind: 'card',
  fields: [
    {
      key: 'secretKey',
      label: { en: 'API token', ar: 'رمز الربط (API token)' },
      hint: { en: 'From your Ziina business account', ar: 'من حساب أعمالك في زينة' },
      secret: true,
      need: 'pay',
    },
    {
      key: 'webhookSecret',
      label: { en: 'Webhook secret', ar: 'المفتاح السري للإشعارات' },
      hint: { en: 'The secret you gave when adding our address', ar: 'المفتاح الذي حددته عند إضافة عنواننا' },
      secret: true,
      need: 'callback',
    },
  ],
  addresses: { test: BASE, live: BASE },
  can: {
    hostedPage: true,
    refunds: 'full_and_part',
    repeatableRefunds: true,
    holdAndCapture: false,
    wallets: ['apple_pay', 'google_pay'],
    payByLink: true,
    news: 'webhook',
    webhookByHand: true,
    payLater: false,
  },
  confirmed: false,
  sources: ['https://docs.ziina.com/api-reference, read 2027-01-01'],
  connect: ({ values, testMode }, { send }) =>
    ziinaGateway(values.secretKey ?? '', testMode, send, values.webhookSecret),
}
export default company
