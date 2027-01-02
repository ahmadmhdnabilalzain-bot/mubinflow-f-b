import { paidWith } from '../card.ts'
import {
  addressOf,
  callGateway,
  type Fetch,
  type GatewayAccount,
  type GatewayCompany,
  GatewayRefused,
  type GatewayStatus,
  GatewayUnreachable,
  type PaymentGateway,
  readNothing,
} from '../gateway.ts'

/**
 * Checkout.com, through Payment Links: the link runs out when our page does, which the Hosted Payments Page
 * cannot be told to do. Amounts are in minor units, so AED amounts are fils. Never run against the real service.
 *
 * Callbacks are not used. A payment's webhook is not confirmed to name the payment link it came from, and our
 * reference for a payment is the link's id, so the company is only asked.
 *
 * NOT confirmed from a source:
 * - The abilities declared in "can" for wallets and for holding money: none of the calls here uses them.
 * - GET /payment-links/{id}: the fields status ("Active", "Payment Received", "Expired"), payment_id, amount and
 *   currency come from search extracts of the documentation, and _links.redirect.href likewise.
 * - GET /payments/{id}/actions: the fields type ("Refund"), reference, approved, and whether a refund still being
 *   processed is listed.
 * - Cko-Idempotency-Key on POST /payment-links (it is documented for payments and refunds).
 * - Where the prefix and the keys are shown in the dashboard.
 */

interface Link {
  reference?: string
  id?: string
  status?: string
  payment_id?: string
  amount?: number
  currency?: string
  _links?: { redirect?: { href?: string } }
}

interface Payment {
  status?: string
  amount?: number
  currency?: string
  balances?: { total_captured?: number }
  source?: { scheme?: string; issuer_country?: string }
}

interface Action {
  id?: string
  type?: string
  reference?: string
  approved?: boolean
}

/** The money has been taken. "Authorized" is not here: it is not taken yet. */
const TAKEN = ['Captured', 'Partially Captured', 'Paid', 'Partially Refunded', 'Refunded']
const OVER = ['Declined', 'Canceled', 'Expired', 'Voided']

/** The prefix becomes part of the host the secret key is sent to, so nothing but letters and digits passes. */
function hostOf(base: string, typed: string): string {
  const prefix = typed
    .trim()
    .toLowerCase()
    .replace(/^cli_(.{8}).*$/, '$1')
  if (!prefix) return base
  if (!/^[a-z0-9]{1,40}$/.test(prefix)) {
    throw new GatewayRefused('The Checkout.com URL prefix has only letters and digits')
  }
  return base.replace('https://', `https://${prefix}.`)
}

export function checkoutComGateway(account: GatewayAccount, send: Fetch, now: Date): PaymentGateway {
  const { secretKey = '', prefix = '', processingChannelId = '' } = account.values
  const call = async (method: string, path: string, body?: unknown, idempotencyKey?: string) =>
    (await callGateway(send, `${hostOf(addressOf(company, account), prefix)}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${secretKey}`,
        'content-type': 'application/json',
        ...(idempotencyKey ? { 'cko-idempotency-key': idempotencyKey } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })) as unknown
  const link = async (ref: string) =>
    ((await call('GET', `/payment-links/${encodeURIComponent(ref)}`)) ?? {}) as Link
  const paymentOf = (found: Link) => (found.payment_id?.startsWith('pay_') ? found.payment_id : null)

  const status = async (ref: string): Promise<GatewayStatus> => {
    const found = await link(ref)
    const id = paymentOf(found)
    const payment = id
      ? (((await call('GET', `/payments/${encodeURIComponent(id)}`)) ?? {}) as Payment)
      : null
    const taken = TAKEN.includes(payment?.status ?? '')
    const amount = taken ? (payment?.balances?.total_captured ?? payment?.amount) : found.amount
    const currency = (taken ? payment?.currency : undefined) ?? found.currency
    // A declined card leaves the link open for another try: only a link that ran out has failed.
    const failed = found.status === 'Expired' && (!payment || OVER.includes(payment.status ?? ''))
    const answer: GatewayStatus = {
      state: taken ? 'paid' : failed ? 'failed' : 'pending',
      amountFils: typeof amount === 'number' ? amount : null,
      ...(currency ? { currency } : {}),
      ...(found.reference ? { reference: found.reference } : {}),
    }
    return paidWith(answer, payment?.source?.scheme, payment?.source?.issuer_country)
  }

  return {
    check: () => readNothing(() => link('pl_000000000000')),
    async createPayment(input) {
      const created = (await call(
        'POST',
        '/payment-links',
        {
          amount: input.amountFils,
          currency: 'AED',
          // At most 30 characters for an American Express card. sameReference() knows the start of our number.
          reference: input.paymentId.replaceAll('-', '').slice(0, 30),
          description: input.description.slice(0, 100),
          expires_in: Math.max(1, Math.ceil((input.expiresAt.getTime() - now.getTime()) / 1000)),
          billing: { address: { country: 'AE' } },
          locale: input.language === 'ar' ? 'ar' : 'en-GB',
          // The paid page shows a button back to us. There is no automatic redirect for a link.
          return_url: input.successUrl,
          ...(processingChannelId ? { processing_channel_id: processingChannelId } : {}),
        },
        input.paymentId,
      )) as Link
      const payUrl = created?._links?.redirect?.href
      if (!created?.id || !payUrl) throw new GatewayUnreachable('Checkout.com did not give a payment link')
      return { ref: created.id, payUrl }
    },
    status,
    // No call closes a link: it runs out by itself after expires_in.
    cancel: status,
    async refund({ ref, refundId, amountFils }) {
      const id = paymentOf(await link(ref))
      if (!id) throw new GatewayRefused('This link was not paid')
      const path = `/payments/${encodeURIComponent(id)}`
      // The idempotency key is remembered for a limited time only, so what was already done is looked up first.
      const actions = await call('GET', `${path}/actions`)
      const before = Array.isArray(actions)
        ? (actions as Action[]).find(
            (action) =>
              action.type === 'Refund' && action.reference === refundId && action.approved !== false,
          )
        : undefined
      if (before) return { state: 'done', ref: before.id ?? refundId }
      const answer = (await call(
        'POST',
        `${path}/refunds`,
        { amount: amountFils, reference: refundId },
        refundId,
      )) as { action_id?: string }
      if (!answer?.action_id) throw new GatewayUnreachable('Checkout.com did not name the refund')
      return { state: 'done', ref: answer.action_id }
    },
    readCallback: () => null,
  }
}

const company: GatewayCompany = {
  id: 'checkout_com',
  name: { en: 'Checkout.com', ar: 'تشيك أوت (Checkout.com)' },
  kind: 'card',
  fields: [
    {
      key: 'secretKey',
      shape: 'sk_[\\w*#$=]+',
      label: { en: 'Secret key', ar: 'المفتاح السري' },
      hint: {
        en: 'Checkout.com dashboard: Developers, Keys. It starts with sk_',
        ar: 'لوحة Checkout.com: Developers ثم Keys. يبدأ بـ sk_',
      },
      secret: true,
      need: 'pay',
    },
    {
      key: 'prefix',
      label: { en: 'API URL prefix', ar: 'بادئة رابط الربط (API)' },
      hint: {
        en: 'The first part of your API base URL in the dashboard under Developers: the 8 characters before .api',
        ar: 'أول جزء من رابط الـ API في لوحة التحكم ضمن Developers: الأحرف الثمانية قبل ‎.api',
      },
      secret: false,
      need: 'pay',
    },
    {
      key: 'processingChannelId',
      label: { en: 'Processing channel ID', ar: 'معرّف قناة المعالجة' },
      hint: {
        en: 'Only if your account has more than one channel. It starts with pc_',
        ar: 'فقط إذا كان في حسابك أكثر من قناة. يبدأ بـ pc_',
      },
      secret: false,
      need: 'optional',
    },
  ],
  addresses: { test: 'https://api.sandbox.checkout.com', live: 'https://api.checkout.com' },
  can: {
    hostedPage: true,
    refunds: 'full_and_part',
    repeatableRefunds: true,
    holdAndCapture: true,
    wallets: ['apple_pay', 'google_pay'],
    payByLink: true,
    news: 'polling',
    payLater: false,
  },
  confirmed: false,
  sources: [
    'https://github.com/checkout/checkout-sdk-php (master: PaymentLinkRequest, PaymentLinksClient, PaymentsClient, RefundRequest, ApiClient), read 2027-01-02',
    'npm checkout-sdk-node 5.11.1 (base addresses and account prefix), read 2027-01-02',
    'https://github.com/checkout/checkout-magento2-plugin (master: payment statuses and balances), read 2027-01-02',
    'Search extracts of https://www.checkout.com/docs (payment link statuses, idempotency), read 2027-01-02',
    'source.scheme and source.issuer_country of a payment: search extracts of www.checkout.com/docs (get payment details, card metadata), seen 2027-01-02',
  ],
  connect: (account, { send, now }) => checkoutComGateway(account, send, now),
}
export default company
