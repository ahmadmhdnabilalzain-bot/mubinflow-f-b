import { createHmac } from 'node:crypto'
import { paidWith } from '../card.ts'
import {
  addressOf,
  BadSignature,
  callGateway,
  type GatewayAccount,
  type GatewayCompany,
  type GatewayDeps,
  GatewayRefused,
  type GatewayStatus,
  GatewayUnreachable,
  type PaymentGateway,
} from '../gateway.ts'
import { sameSignature } from '../signature.ts'

/**
 * Geidea (UAE): a signed session, Geidea's hosted page for it, and the orders read by our reference. Test and live
 * are told apart by the keys. Never run against the real service.
 *
 * Not confirmed from Geidea's own code (the first two are from excerpts of docs.geidea.net only):
 * - Reading orders with ?MerchantReferenceId=, and that an unpaid reference answers an empty list with code 000.
 * - That the refund needs no signature: Geidea's plugin sends none, its documentation says one is required.
 * - That AED is accepted: the plugin's UAE settings list other currencies.
 * - That an order that says failed cannot still be paid on the same session.
 * - Cancelling before the guest did anything: no order exists then, and the session runs out by itself.
 */

const ADDRESSES = { test: 'https://api.geidea.ae', live: 'https://api.geidea.ae' }
const PAGE = 'https://payments.geidea.ae/hpp/checkout/?'

interface Order {
  orderId?: string
  merchantReferenceId?: string | null
  status?: string
  detailedStatus?: string
  amount?: number
  totalAmount?: number
  totalCapturedAmount?: number
  currency?: string
  paymentMethod?: { brand?: string | null; issuingCountry?: string | null } | null
}

interface Answer {
  responseCode?: string
  detailedResponseCode?: string
  session?: { id?: string }
  orders?: Order[]
  order?: Order
}

/** Money was taken, whatever happened to it afterwards. */
const PAID = new Set(['Paid', 'Captured', 'PartiallyRefunded', 'Refunded', 'RefundIncomplete'])
const FAILED = new Set([
  'AuthenticationFailed',
  'AuthorizationFailed',
  'PayFailed',
  'Cancelled',
  'ClientTimedOut',
  'ServerTimedOut',
  'Blocked',
  'Voided',
])

export const geideaAmount = (fils: number) =>
  `${Math.floor(fils / 100)}.${String(fils % 100).padStart(2, '0')}`

/** Geidea's numbers are dirhams with at most two decimals: rounding only removes the noise of the multiplication. */
const filsOf = (amount: unknown): number | null =>
  typeof amount === 'number' && Number.isFinite(amount) && amount >= 0 ? Math.round(amount * 100) : null

/** HMAC-SHA256 with the API password, in Base64, of the parts written one after the other. */
export const geideaSignature = (password: string, ...parts: string[]) =>
  createHmac('sha256', password).update(parts.join('')).digest('base64')

/** The form of time Geidea's own SDK and plugin send: 1/2/2027 9:05:00 AM. */
export function geideaTime(at: Date): string {
  const two = (n: number) => String(n).padStart(2, '0')
  const hour = at.getUTCHours()
  const day = `${at.getUTCMonth() + 1}/${at.getUTCDate()}/${at.getUTCFullYear()}`
  const time = `${hour % 12 || 12}:${two(at.getUTCMinutes())}:${two(at.getUTCSeconds())}`
  return `${day} ${time} ${hour < 12 ? 'AM' : 'PM'}`
}

function statusOf(order: Order): GatewayStatus {
  const detail = order.detailedStatus ?? ''
  const currency = order.currency ? { currency: order.currency.toUpperCase() } : {}
  if (PAID.has(detail)) {
    const taken = order.totalCapturedAmount || (order.totalAmount ?? order.amount)
    const amountFils = filsOf(taken)
    const status: GatewayStatus = { state: amountFils === null ? 'pending' : 'paid', amountFils, ...currency }
    return paidWith(status, order.paymentMethod?.brand, order.paymentMethod?.issuingCountry)
  }
  const failed = FAILED.has(detail) || order.status === 'Failed'
  return { state: failed ? 'failed' : 'pending', amountFils: null, ...currency }
}

function connect(account: GatewayAccount, { send, now }: GatewayDeps): PaymentGateway {
  const publicKey = account.values.publicKey ?? ''
  const password = account.values.apiPassword ?? ''
  const authorization = `Basic ${Buffer.from(`${publicKey}:${password}`).toString('base64')}`

  /** A refusal can come with HTTP 200: responseCode 000 is the only success. */
  const call = async (method: string, path: string, body?: unknown) => {
    const answer = (await callGateway(send, `${addressOf(company, account)}${path}`, {
      method,
      headers: { authorization, accept: 'application/json', 'content-type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })) as Answer
    if (!answer.responseCode) throw new GatewayUnreachable('Geidea answered without a response code')
    if (answer.responseCode !== '000') {
      throw new GatewayRefused(
        `Geidea answered ${answer.responseCode}.${answer.detailedResponseCode ?? ''}`,
        null,
      )
    }
    return answer
  }
  const ordersOf = async (ref: string) => {
    const answer = await call(
      'GET',
      `/pgw/api/v1/direct/order?MerchantReferenceId=${encodeURIComponent(ref)}`,
    )
    // Filtered again: without the filter the company lists every order of the merchant.
    return (answer.orders ?? []).filter((order) => order.merchantReferenceId === ref)
  }
  /** One order per attempt may exist: one that was paid counts over every other. */
  const status = async (ref: string): Promise<GatewayStatus> => {
    const all = (await ordersOf(ref)).map(statusOf)
    return (
      all.find((o) => o.state === 'paid') ??
      (all.length > 0 && all.every((o) => o.state === 'failed') ? all[0] : undefined) ?? {
        state: 'pending',
        amountFils: null,
      }
    )
  }

  return {
    async check() {
      await ordersOf('check-of-the-keys')
    },
    async createPayment(input) {
      const amount = geideaAmount(input.amountFils)
      const timestamp = geideaTime(now)
      const answer = await call('POST', '/payment-intent/api/v2/direct/session', {
        amount,
        currency: 'AED',
        merchantReferenceId: input.paymentId,
        timestamp,
        signature: geideaSignature(password, publicKey, amount, 'AED', input.paymentId, timestamp),
        callbackUrl: input.notifyUrl,
        returnUrl: input.returnUrl,
        language: input.language,
        paymentOperation: 'Pay',
      })
      const session = answer.session?.id
      if (!session) throw new GatewayRefused('Geidea did not give a session')
      return { ref: input.paymentId, payUrl: `${PAGE}${encodeURIComponent(session)}` }
    },
    status,
    async cancel(ref) {
      for (const order of await ordersOf(ref)) {
        if (statusOf(order).state !== 'pending') continue
        try {
          await call('POST', '/pgw/api/v1/direct/cancel', {
            orderId: order.orderId,
            reason: 'CancelledByUser',
          })
        } catch (error) {
          // It may have been paid in the meantime: what follows asks.
          if (!(error instanceof GatewayRefused)) throw error
        }
      }
      return status(ref)
    },
    async refund({ ref, refundId, amountFils }) {
      const paid = (await ordersOf(ref)).find((order) => statusOf(order).state === 'paid')
      if (!paid?.orderId) throw new GatewayRefused('Geidea has no paid order for this payment')
      let answer: Answer
      try {
        answer = await call('POST', '/pgw/api/v1/direct/refund', {
          orderId: paid.orderId,
          refundAmount: Number(geideaAmount(amountFils)),
        })
      } catch (error) {
        if (error instanceof GatewayRefused && error.status === null)
          return { state: 'failed', ref: refundId }
        throw error
      }
      const detail = answer.order?.detailedStatus
      if (detail !== 'Refunded' && detail !== 'PartiallyRefunded') {
        throw new GatewayUnreachable('Geidea did not say the refund happened')
      }
      return { state: 'done', ref: refundId }
    },
    readCallback({ rawBody }) {
      const message = JSON.parse(rawBody) as {
        order?: Order
        signature?: string
        timeStamp?: string
      } | null
      const order = message?.order
      if (!order || typeof order.amount !== 'number' || typeof message.signature !== 'string') {
        throw new BadSignature()
      }
      const expected = geideaSignature(
        password,
        publicKey,
        order.amount.toFixed(2),
        order.currency ?? '',
        order.orderId ?? '',
        order.status ?? '',
        order.merchantReferenceId ?? '',
        message.timeStamp ?? '',
      )
      if (!password || !sameSignature(message.signature, expected)) throw new BadSignature()
      // The signature does not cover detailedStatus or what was captured, so the company is asked.
      return order.merchantReferenceId ? { ref: order.merchantReferenceId, askAgain: true } : null
    },
  }
}

const company: GatewayCompany = {
  id: 'geidea',
  name: { en: 'Geidea', ar: 'جيديا' },
  kind: 'card',
  fields: [
    {
      key: 'publicKey',
      label: { en: 'Merchant public key', ar: 'المفتاح العام للتاجر (Merchant public key)' },
      hint: {
        en: 'Geidea merchant portal, under the payment gateway settings',
        ar: 'بوابة تاجر جيديا، ضمن إعدادات بوابة الدفع',
      },
      secret: false,
      need: 'pay',
    },
    {
      key: 'apiPassword',
      label: { en: 'API password', ar: 'كلمة مرور واجهة برمجة التطبيقات (API Password)' },
      hint: {
        en: 'Geidea merchant portal, under the payment gateway settings. Not the password you sign in with',
        ar: 'بوابة تاجر جيديا، ضمن إعدادات بوابة الدفع، وهي غير كلمة مرور تسجيل الدخول',
      },
      secret: true,
      need: 'pay',
    },
  ],
  addresses: ADDRESSES,
  can: {
    hostedPage: true,
    refunds: 'full_and_part',
    repeatableRefunds: false,
    holdAndCapture: true,
    wallets: ['apple_pay'],
    payByLink: true,
    news: 'webhook',
    payLater: false,
  },
  confirmed: false,
  sources: [
    'https://github.com/GeideaSolutions/WooCommerce-Geidea-Payment (3.5.2): UAE addresses, signatures, refund, read 2027-01-02',
    'https://github.com/GeideaSolutions/Android-SDK: hosted page address, order fields and statuses, cancel, read 2027-01-02',
    'https://docs.geidea.net/docs/fetch-transaction-or-order-details-by-merchant-reference, search excerpts only, read 2027-01-02',
    'orders[].paymentMethod.brand: github.com/GeideaSolutions/WooCommerce-Geidea-Payment ReturnHandler.php, seen 2027-01-02',
    'orders[].paymentMethod.issuingCountry: docs.geidea.net/docs/fetch-1, search excerpts only (its samples show it empty), seen 2027-01-02',
  ],
  connect,
}
export default company
