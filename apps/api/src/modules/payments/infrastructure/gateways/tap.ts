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
 * Tap Payments charges on Tap's own page (source "src_all"). Amounts are decimal dirhams. The same address serves
 * test and live: the key decides. Never run against the real service.
 *
 * Callbacks: Tap signs them in a "hashstring" header, but only community libraries spell out how, and Tap's own
 * documentation could not be read. So a callback proves nothing here: Tap is asked about the charge it names.
 *
 * NOT confirmed from a source:
 * - The abilities declared in "can" for wallets and for holding money: none of the calls here uses them.
 * - Which customer fields a charge must have. The documentation is reported to want a first name and an email or
 *   phone; we know neither, so "Guest" and an address at the venue's own host are sent, with receipts off.
 * - transaction.expiry and reference.idempotent (community library and search extracts, not Tap's own code).
 * - The status values other than CAPTURED, AUTHORIZED and PENDING, for charges and for refunds.
 * - How an error looks, and that reading an unknown charge answers 400 or 404.
 * - Where the keys are shown in the dashboard.
 * Refunds are not sent again by themselves: reference.idempotent is reported to be remembered for 24 hours only.
 */

interface Charge {
  card?: { brand?: string; scheme?: string }
  reference?: { order?: string }
  id?: string
  status?: string
  amount?: number
  currency?: string
  transaction?: { url?: string }
  errors?: unknown
}

const FAILED = ['ABANDONED', 'CANCELLED', 'FAILED', 'DECLINED', 'RESTRICTED', 'VOID', 'TIMEDOUT']
const REFUND_DONE = ['REFUNDED', 'PENDING', 'ACCEPTED', 'INITIATED', 'IN_PROGRESS', 'SUCCEEDED']
const REFUND_FAILED = ['FAILED', 'DECLINED', 'RESTRICTED', 'REJECTED', 'CANCELLED']

const moneyOf = (charge: Charge): GatewayStatus => ({
  state: charge.status === 'CAPTURED' ? 'paid' : FAILED.includes(charge.status ?? '') ? 'failed' : 'pending',
  amountFils: typeof charge.amount === 'number' ? Math.round(charge.amount * 100) : null,
  ...(charge.currency ? { currency: charge.currency.toUpperCase() } : {}),
  ...(charge.reference?.order ? { reference: charge.reference.order } : {}),
})

/** "scheme" names the local network of a card that has two, such as mada beside Visa. No issuing country is shown. */
const statusOf = (charge: Charge) => paidWith(moneyOf(charge), charge.card?.scheme || charge.card?.brand)

export function tapGateway(account: GatewayAccount, send: Fetch, now: Date): PaymentGateway {
  const { secretKey = '' } = account.values
  const call = async (method: string, path: string, body?: unknown, headers?: Record<string, string>) => {
    const answer = (await callGateway(send, `${addressOf(company, account)}${path}`, {
      method,
      headers: { authorization: `Bearer ${secretKey}`, 'content-type': 'application/json', ...headers },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })) as Charge
    if (answer?.errors) throw new GatewayRefused('Tap refused the request')
    return answer
  }
  const charge = (ref: string) => call('GET', `/charges/${encodeURIComponent(ref)}`)
  const status = async (ref: string) => statusOf(await charge(ref))

  return {
    check: () => readNothing(() => charge('chg_TS000000000000000000000000')),
    async createPayment(input) {
      const minutes = Math.ceil((input.expiresAt.getTime() - now.getTime()) / 60_000)
      const created = await call(
        'POST',
        '/charges',
        {
          amount: input.amountFils / 100,
          currency: 'AED',
          description: input.description,
          reference: { transaction: input.paymentId, order: input.paymentId, idempotent: input.paymentId },
          // Tap takes 5 to 60 minutes.
          transaction: { expiry: { period: Math.min(60, Math.max(5, minutes)), type: 'MINUTE' } },
          receipt: { email: false, sms: false },
          customer: { first_name: 'Guest', email: `guest@${new URL(input.successUrl).hostname}` },
          source: { id: 'src_all' },
          post: { url: input.notifyUrl },
          redirect: { url: input.successUrl },
        },
        { lang_code: input.language },
      )
      const payUrl = created.transaction?.url
      if (!created.id || !payUrl) throw new GatewayRefused('Tap did not give a payment page')
      return { ref: created.id, payUrl }
    },
    status,
    // Tap has no call that cancels a charge: its page runs out by itself.
    cancel: status,
    async refund({ ref, refundId, amountFils }) {
      const answer = await call('POST', '/refunds', {
        charge_id: ref,
        amount: amountFils / 100,
        currency: 'AED',
        reason: 'requested_by_customer',
        reference: { merchant: refundId, idempotent: refundId },
      })
      const state = answer.status ?? ''
      if (answer.id && REFUND_DONE.includes(state)) return { state: 'done', ref: answer.id }
      if (answer.id && REFUND_FAILED.includes(state)) return { state: 'failed', ref: answer.id }
      throw new GatewayUnreachable('Tap did not say what became of the refund')
    },
    readCallback({ rawBody }) {
      const message = JSON.parse(rawBody || 'null') as { id?: unknown } | null
      const id = message?.id
      return typeof id === 'string' && /^chg_\w+$/.test(id) ? { ref: id, askAgain: true } : null
    },
  }
}

const BASE = 'https://api.tap.company/v2'

const company: GatewayCompany = {
  id: 'tap',
  name: { en: 'Tap Payments', ar: 'تاب للمدفوعات' },
  kind: 'card',
  fields: [
    {
      key: 'secretKey',
      shape: 'sk_(test|live)_\\w+',
      label: { en: 'Secret API key', ar: 'المفتاح السري (Secret key)' },
      hint: {
        en: 'Tap dashboard: API credentials. sk_test_ for testing, sk_live_ for real payments',
        ar: 'لوحة تاب: API credentials. ‏sk_test_ للتجربة و sk_live_ للمدفوعات الفعلية',
      },
      secret: true,
      need: 'pay',
    },
  ],
  addresses: { test: BASE, live: BASE },
  can: {
    hostedPage: true,
    refunds: 'full_and_part',
    repeatableRefunds: false,
    holdAndCapture: true,
    wallets: ['apple_pay', 'google_pay'],
    payByLink: false,
    news: 'webhook',
    payLater: false,
  },
  confirmed: false,
  sources: [
    'https://github.com/Tap-Payments/Tap-WooCommerce-V2, Tap-WooCommerce-V1, Plugin-WooCommerce-All-in-one and Plugin-Magento (charges, refunds, lang_code), read 2027-01-02',
    'Packagist tappay/laravel-tap-payment, community library (expiry, idempotent, statuses), read 2027-01-02',
    'Search extracts of https://developers.tap.company (charge and refund statuses, idempotency), read 2027-01-02',
    'card.scheme and card.brand of a charge: developers.tap.company/docs/merchant-initiated-transaction, search excerpts, and the Card type of @tap-payments/node 0.1.4, seen 2027-01-02',
  ],
  connect: (account, { send, now }) => tapGateway(account, send, now),
}
export default company
