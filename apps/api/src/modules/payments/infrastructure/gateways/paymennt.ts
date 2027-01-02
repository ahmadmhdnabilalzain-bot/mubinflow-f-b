import { formatAed, parseAed } from '@mubinflow/core'
import {
  addressOf,
  callGateway,
  type Fetch,
  type GatewayCompany,
  GatewayRefused,
  type GatewayStatus,
  type PaymentGateway,
} from '../gateway.ts'

/**
 * Paymennt (formerly PointCheckout, Dubai): a payment-link checkout. The web checkout would send the guest back to us,
 * but it insists on the guest's name, email, billing address and items, which we do not have; so the link checkout is
 * used, and the guest is not sent back. Amounts are dirhams as numbers with decimals. Never run against a real account.
 *
 * NOT CONFIRMED:
 * - the exact spelling of status values (the description writes "Partially refunded", the PHP library
 *   PARTIALLY_REFUNDED): both are read;
 * - that the link checkout's redirectUrl is its payment page;
 * - how long requestId and orderId may be;
 * - the webhook's body and how its hmacKey signs it: no callback is read, every payment is asked about.
 */
const LIVE = 'https://api.paymennt.com/mer/v2.0'
const TEST = 'https://api.test.paymennt.com/mer/v2.0'

interface Checkout {
  requestId?: string
  id?: string
  redirectUrl?: string
  status?: string
  amount?: number | string
  currency?: string
}

const STATE: Record<string, GatewayStatus['state']> = {
  PAID: 'paid',
  PARTIALLY_REFUNDED: 'paid',
  FAILED: 'failed',
  CANCELLED: 'failed',
  EXPIRED: 'failed',
}

const filsOf = (amount: unknown): number | null => {
  if (typeof amount !== 'string' && typeof amount !== 'number') return null
  try {
    return parseAed(String(amount).replace(/(\.\d\d)0+$/, '$1'))
  } catch {
    return null
  }
}

const statusOf = (checkout: Checkout): GatewayStatus => ({
  state: STATE[(checkout.status ?? '').toUpperCase().replaceAll(' ', '_')] ?? 'pending',
  amountFils: filsOf(checkout.amount),
  ...(checkout.currency ? { currency: checkout.currency } : {}),
  ...(checkout.requestId ? { reference: checkout.requestId } : {}),
})

export function paymenntGateway(
  key: string,
  secret: string,
  send: Fetch,
  now: Date,
  address = LIVE,
): PaymentGateway {
  const call = async (method: string, path: string, body?: unknown): Promise<Checkout> => {
    const answer = (await callGateway(send, `${address}${path}`, {
      method,
      headers: {
        'x-pointcheckout-api-key': key,
        'x-pointcheckout-api-secret': secret,
        'content-type': 'application/json',
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })) as { success?: boolean; result?: Checkout }
    // A refusal can come with 200. Its words are not repeated: they may hold what we sent.
    if (answer.success !== true) throw new GatewayRefused('Paymennt said no')
    return answer.result ?? {}
  }
  const path = (ref: string) => `/checkout/${encodeURIComponent(ref)}`
  const status = async (ref: string) => statusOf(await call('GET', path(ref)))

  return {
    async check() {
      await call('GET', '/checkout?size=1')
    },
    async createPayment(input) {
      const created = await call('POST', '/checkout/link', {
        requestId: input.paymentId,
        orderId: input.paymentId,
        description: input.description,
        currency: 'AED',
        amount: Number(formatAed(input.amountFils)),
        language: input.language,
        // Paymennt takes 15 minutes to a week.
        expiresIn: Math.min(
          10_080,
          Math.max(15, Math.ceil((input.expiresAt.getTime() - now.getTime()) / 60_000)),
        ),
        sendEmail: false,
        sendSms: false,
      })
      if (!created.id || !created.redirectUrl) {
        throw new GatewayRefused('Paymennt did not give a payment page')
      }
      return { ref: created.id, payUrl: created.redirectUrl }
    },
    status,
    async cancel(ref) {
      try {
        return statusOf(await call('POST', `${path(ref)}/cancel`, {}))
      } catch (error) {
        // Only an unpaid checkout can be cancelled: ask what happened to it instead.
        if (!(error instanceof GatewayRefused)) throw error
        return status(ref)
      }
    },
    async refund({ ref, refundId, amountFils }) {
      const query = new URLSearchParams({
        amount: formatAed(amountFils),
        currency: 'AED',
        note: `Refund ${refundId}`,
      })
      await call('POST', `${path(ref)}/refund?${query.toString()}`, {})
      return { state: 'done', ref: refundId }
    },
    readCallback() {
      return null
    },
  }
}

const company: GatewayCompany = {
  id: 'paymennt',
  name: { en: 'Paymennt', ar: 'Paymennt (بوينت تشيك أوت)' },
  kind: 'card',
  fields: [
    {
      key: 'apiKey',
      label: { en: 'API key', ar: 'مفتاح API' },
      hint: {
        en: 'Paymennt dashboard, developer (API keys) section',
        ar: 'لوحة Paymennt، قسم المطورين (API keys)',
      },
      secret: false,
      need: 'pay',
    },
    {
      key: 'secretKey',
      label: { en: 'API secret', ar: 'المفتاح السري API secret' },
      hint: { en: 'Shown beside the API key', ar: 'يظهر بجانب مفتاح API' },
      secret: true,
      need: 'pay',
    },
  ],
  addresses: { test: TEST, live: LIVE },
  can: {
    hostedPage: true,
    refunds: 'full_and_part',
    repeatableRefunds: false,
    holdAndCapture: true,
    wallets: [],
    payByLink: true,
    news: 'polling',
    payLater: false,
  },
  confirmed: false,
  sources: [
    "Paymennt's OpenAPI description (github.com/abdullahkhan1214/paymennt-docs api/paymennt.yml, a copy of their documentation repository), read 2027-01-02",
    'Packagist paymennt/paymennt-php and github.com/paymennt/woocommerce (official), read 2027-01-02',
  ],
  connect: (account, { send, now }) =>
    paymenntGateway(
      account.values.apiKey ?? '',
      account.values.secretKey ?? '',
      send,
      now,
      addressOf(company, account),
    ),
}
export default company
