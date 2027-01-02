import { paidWith } from '../card.ts'
import {
  addressOf,
  callGateway,
  type Fetch,
  type GatewayCompany,
  GatewayRefused,
  type GatewayStatus,
  GatewayUnreachable,
  type PaymentGateway,
  readNothing,
} from '../gateway.ts'

/**
 * N-Genius Online by Network International: a hosted payment page for one "order" per payment, amounts in fils.
 * Written from Network's own plugins, never run against the real service.
 *
 * Not confirmed from a source:
 * - Webhooks: how the body is laid out (only a shared header set in the portal proves them). None is read; every
 *   payment is asked about.
 * - Order state "CANCELLED" and "REFUNDED": whether money was taken. Both stay pending.
 * - The language of the payment page: nothing is sent.
 * - Whether billingAddress and emailAddress may be left out of a new order. The plugins always send them.
 * - That the browser comes back with "?ref=" added: nothing here depends on it.
 * - Outlets outside the UAE use other addresses, which are not offered.
 * - The wallets listed as abilities, and pay by link: they depend on the account.
 * - POST (not PUT) on the reversal link of an unsettled payment: taken from the Magento plugin's refund.
 */

const ADDRESSES = {
  test: 'https://api-gateway.sandbox.ngenius-payments.com',
  live: 'https://api-gateway.ngenius-payments.com',
}
const PAYMENT_TYPE = 'application/vnd.ni-payment.v2+json'
const REFUND_FAILED = ['FAILED', 'DECLINED', 'REJECTED', 'CANCELLED']

interface Money {
  value?: number
  currencyCode?: string
}
interface Link {
  href?: string
}
interface Entry {
  state?: string
  amount?: Money
  _links?: Record<string, Link | undefined>
}
interface Payment extends Entry {
  paymentMethod?: { name?: string }
  _embedded?: { 'cnp:capture'?: Entry[]; 'cnp:refund'?: Entry[] }
}
interface Order {
  merchantOrderReference?: string
  reference?: string
  amount?: Money
  _links?: Record<string, Link | undefined>
  _embedded?: { payment?: Payment[] }
}

// AUTHORISED is not here: a sale is asked for, so money only held is not money taken.
const STATE: Record<string, GatewayStatus['state']> = {
  PURCHASED: 'paid',
  CAPTURED: 'paid',
  PARTIALLY_REFUNDED: 'paid',
  FAILED: 'failed',
  REVERSED: 'failed',
}

/** An order can hold several tries: the one that took money says what became of it, else the latest. */
function paymentOf(order: Order): Payment | undefined {
  const payments = order._embedded?.payment ?? []
  return payments.find((p) => STATE[p.state ?? ''] === 'paid') ?? payments.at(-1)
}

function statusOf(order: Order): GatewayStatus {
  const payment = paymentOf(order)
  const money = payment?.amount ?? order.amount
  const amountFils = Number.isSafeInteger(money?.value) ? (money?.value as number) : null
  let state = STATE[payment?.state ?? ''] ?? 'pending'
  if (state === 'paid' && amountFils === null) state = 'pending'
  const status: GatewayStatus = {
    state,
    amountFils,
    ...(money?.currencyCode ? { currency: money.currencyCode } : {}),
    ...(order.merchantOrderReference ? { reference: order.merchantOrderReference } : {}),
  }
  // No field for the country that issued the card could be confirmed.
  return paidWith(status, payment?.paymentMethod?.name)
}

/** Where a refund of this payment is asked for, as Network's library chooses it. */
function refundAddress(payment: Payment): { url: string; reversal: boolean } | null {
  const capture = payment._embedded?.['cnp:capture']?.[0]
  const cancel = payment._links?.['cnp:cancel']?.href
  // Not settled yet: only the whole payment can be taken back.
  if (payment.state === 'PURCHASED' && !capture && !payment._links?.['cnp:refund']?.href && cancel) {
    return { url: cancel, reversal: true }
  }
  const self = capture?._links?.self?.href
  const url =
    capture?._links?.['cnp:refund']?.href ??
    payment._links?.['cnp:refund']?.href ??
    (self ? `${self}/refund` : undefined)
  return url ? { url, reversal: false } : null
}

/** Signed-in requests to N-Genius, also for Aani, which starts on the same orders. */
export function nGeniusClient(apiKey: string, base: string, send: Fetch) {
  let token: string | null = null
  const errorsAsRefusal = (answer: Record<string, unknown>) => {
    if (answer.errors) throw new GatewayRefused('N-Genius refused the request')
    return answer
  }
  const signIn = async () => {
    if (token) return token
    const answer = errorsAsRefusal(
      await callGateway(send, `${base}/identity/auth/access-token`, {
        method: 'POST',
        headers: {
          authorization: `Basic ${apiKey}`,
          'content-type': 'application/vnd.ni-identity.v1+json',
        },
      }),
    )
    if (typeof answer.access_token !== 'string') throw new GatewayRefused('N-Genius did not sign us in')
    token = answer.access_token
    return token
  }
  const call = async (method: string, url: string, body?: unknown) => {
    // A link from an answer gets our token only when it stays with the company.
    if (new URL(url).origin !== new URL(base).origin) {
      throw new GatewayUnreachable('N-Genius answered with an address elsewhere')
    }
    return errorsAsRefusal(
      await callGateway(send, url, {
        method,
        headers: {
          authorization: `Bearer ${await signIn()}`,
          'content-type': PAYMENT_TYPE,
          accept: PAYMENT_TYPE,
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      }),
    )
  }
  return call
}

export function nGeniusGateway(
  apiKey: string,
  outlet: string,
  base: string,
  send: Fetch = fetch,
): PaymentGateway {
  const call = nGeniusClient(apiKey, base, send)
  const orders = `${base}/transactions/outlets/${encodeURIComponent(outlet)}/orders`
  const order = async (ref: string) => (await call('GET', `${orders}/${encodeURIComponent(ref)}`)) as Order

  return {
    check: () => readNothing(() => order('00000000-0000-0000-0000-000000000000')),
    async createPayment(input) {
      const created = (await call('POST', orders, {
        action: 'SALE',
        amount: { currencyCode: 'AED', value: input.amountFils },
        merchantAttributes: {
          // Our own return address: it has no "?", so whatever Network adds to it does no harm.
          redirectUrl: input.returnUrl,
          cancelUrl: `${input.returnUrl}?cancelled=1`,
          skipConfirmationPage: true,
        },
        merchantOrderReference: input.paymentId,
      })) as Order
      const payUrl = created._links?.payment?.href
      if (!created.reference || !payUrl) throw new GatewayRefused('N-Genius did not give a payment page')
      return { ref: created.reference, payUrl }
    },
    async status(ref) {
      return statusOf(await order(ref))
    },
    async cancel(ref) {
      // An order that was not paid cannot be closed: Network's plugins only reverse a payment already made.
      return statusOf(await order(ref))
    },
    async refund({ ref, refundId, amountFils }) {
      const paid = paymentOf(await order(ref))
      const address = paid && refundAddress(paid)
      if (!paid || !address) throw new GatewayRefused('N-Genius cannot refund this payment')
      if (address.reversal && paid.amount?.value !== amountFils) {
        throw new GatewayRefused('N-Genius can only give back all of a payment that is not settled yet')
      }
      const answer = (await call('POST', address.url, {
        amount: { currencyCode: 'AED', value: amountFils },
      })) as Payment
      const last = answer._embedded?.['cnp:refund']?.at(-1)
      if (!last) {
        if (answer.state === 'REVERSED') return { state: 'done', ref: refundId }
        throw new GatewayUnreachable('N-Genius did not say what became of the refund')
      }
      if (!last.state) throw new GatewayUnreachable('N-Genius did not say what became of the refund')
      return {
        state: REFUND_FAILED.includes(last.state.toUpperCase()) ? 'failed' : 'done',
        ref: last._links?.self?.href?.split('/').at(-1) ?? refundId,
      }
    },
    readCallback() {
      return null
    },
  }
}

const company: GatewayCompany = {
  id: 'network_international',
  name: { en: 'Network International (N-Genius)', ar: 'نتورك إنترناشيونال (N-Genius)' },
  kind: 'card',
  fields: [
    {
      key: 'secretKey',
      label: { en: 'Service account API key', ar: 'مفتاح API لحساب الخدمة' },
      hint: {
        en: 'N-Genius Online portal: Settings, Integrations, Service accounts',
        ar: 'بوابة N-Genius Online: Settings ثم Integrations ثم Service accounts',
      },
      secret: true,
      need: 'pay',
    },
    {
      key: 'outletRef',
      label: { en: 'Outlet reference', ar: 'الرقم المرجعي للمنفذ (Outlet reference)' },
      hint: {
        en: 'N-Genius Online portal: Settings, Organisational hierarchy, your outlet',
        ar: 'بوابة N-Genius Online: Settings ثم Organisational hierarchy ثم المنفذ (Outlet) الخاص بك',
      },
      secret: false,
      need: 'pay',
    },
  ],
  addresses: ADDRESSES,
  can: {
    hostedPage: true,
    refunds: 'full_and_part',
    repeatableRefunds: false,
    holdAndCapture: true,
    wallets: ['apple_pay', 'google_pay', 'samsung_pay'],
    payByLink: true,
    news: 'polling',
    payLater: false,
  },
  confirmed: false,
  sources: [
    'https://github.com/network-international/ngenius-woocommerce-plugin (commit 26de5de), read 2027-01-02',
    'https://github.com/network-international/ngenius-magento-plugin (commit 4bfb9be), read 2027-01-02',
    'https://github.com/network-international/ngenius-common (commit ba2a9db), read 2027-01-02',
    '_embedded.payment[].paymentMethod.name: ngenius-common ApiProcessor.php (commit ba2a9db above), seen 2027-01-02',
  ],
  connect: (account, { send }) =>
    nGeniusGateway(
      account.values.secretKey ?? '',
      account.values.outletRef ?? '',
      addressOf({ addresses: ADDRESSES }, account),
      send,
    ),
}
export default company
