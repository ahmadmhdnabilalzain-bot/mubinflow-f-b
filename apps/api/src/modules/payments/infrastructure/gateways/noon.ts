import { paidWith } from '../card.ts'
import {
  addressOf,
  type Fetch,
  type GatewayAccount,
  type GatewayCompany,
  type GatewayDeps,
  GatewayRefused,
  type GatewayStatus,
  GatewayUnreachable,
  type PaymentGateway,
  requestGateway,
} from '../gateway.ts'

/**
 * noon payments, Payment API: every call goes to /payment/v1/order, and the guest pays on noon's hosted page.
 * Never run against the real service, and noon's documentation could only be read as search excerpts.
 *
 * Not confirmed:
 * - The scheme word of the Authorization header: "Key_Test" and "Key_Live" are what community libraries send,
 *   excerpts of noon's documentation show "Key".
 * - The request of REFUND beyond apiOperation, transaction.transactionReference and
 *   targetTransactionIdentifier, and the request of CANCEL altogether.
 * - The names id, type, status and transactionReference in the order's transactions, and the scale of amounts
 *   (dirhams with two decimals).
 * - Which resultCode means "no such order", and which HTTP status goes with a refusal.
 * - The limits on order.reference and order.name.
 * - A webhook is only a reason to ask: its documented signature covers no amount, and it is not checked here.
 */

const ADDRESSES = {
  test: 'https://api-test.noonpayments.com/payment/v1',
  live: 'https://api.noonpayments.com/payment/v1',
}

interface Transaction {
  id?: string
  type?: string
  status?: string
  transactionReference?: string
}

interface Order {
  id?: number | string
  status?: string
  amount?: number | string
  currency?: string
  totalCapturedAmount?: number | string
}

interface PaymentDetails {
  brand?: string
  cardCountry?: string
}

interface Answer {
  resultCode?: number
  result?: {
    order?: Order
    transaction?: Transaction
    transactions?: Transaction[]
    paymentDetails?: PaymentDetails
    checkoutData?: { postUrl?: string }
  }
}

/** Invalid credentials, and no Authorization header. */
const BAD_KEYS = [1500, 1522]
/** A successful transaction with this reference is already there. */
const ALREADY_DONE = 19069

/** Money was taken, whatever happened to it afterwards. */
const PAID = new Set(['CAPTURED', 'PARTIALLY_CAPTURED', 'PARTIALLY_REFUNDED', 'REFUNDED'])
const FAILED = new Set(['FAILED', 'CANCELLED', 'EXPIRED', 'REJECTED'])

export const noonAmount = (fils: number) => `${Math.floor(fils / 100)}.${String(fils % 100).padStart(2, '0')}`

/** Dirhams as noon writes them, to fils, without floating point arithmetic. Null: not a whole number of fils. */
export function noonFils(amount: unknown): number | null {
  const parts = /^(\d+)(?:\.(\d{0,2})0*)?$/.exec(String(amount ?? ''))
  return parts ? Number(parts[1]) * 100 + Number((parts[2] ?? '').padEnd(2, '0')) : null
}

function statusOf(order: Order): GatewayStatus {
  const status = order.status ?? ''
  const currency = order.currency ? { currency: order.currency.toUpperCase() } : {}
  if (PAID.has(status)) {
    const taken = order.totalCapturedAmount ?? (status === 'CAPTURED' ? order.amount : undefined)
    // Without an amount we cannot tell what was paid: somebody has to ask again.
    if (noonFils(taken) === null) return { state: 'pending', amountFils: null, ...currency }
    return { state: 'paid', amountFils: noonFils(taken), ...currency }
  }
  return { state: FAILED.has(status) ? 'failed' : 'pending', amountFils: null, ...currency }
}

function connect(account: GatewayAccount, { send }: GatewayDeps): PaymentGateway {
  const { values } = account
  const key = Buffer.from(
    `${values.businessId}.${values.applicationId}:${values.applicationKey}`,
    'utf8',
  ).toString('base64')
  const scheme = account.testMode ? 'Key_Test' : 'Key_Live'

  /** The text of the answer, and the answer read. A refusal with an HTTP error keeps its body for the codes. */
  const call = async (method: string, path: string, body?: unknown, through: Fetch = send) => {
    const url = `${addressOf(company, account)}${path}`
    const text = await requestGateway(through, url, {
      method,
      headers: { authorization: `${scheme} ${key}`, 'content-type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
    let answer: Answer
    try {
      answer = JSON.parse(text) as Answer
    } catch {
      throw new GatewayUnreachable('noon answered something unreadable')
    }
    if (typeof answer.resultCode !== 'number')
      throw new GatewayUnreachable('noon answered without a result code')
    return answer
  }
  const refused = (answer: Answer) => new GatewayRefused(`noon answered result ${answer.resultCode}`)
  const order = async (ref: string) => {
    const answer = await call('GET', `/order/${encodeURIComponent(ref)}`)
    if (answer.resultCode !== 0 || !answer.result?.order) throw refused(answer)
    if (String(answer.result.order.id) !== ref) {
      throw new GatewayUnreachable('noon answered about another order')
    }
    return {
      order: answer.result.order,
      transactions: answer.result.transactions ?? [],
      details: answer.result.paymentDetails,
    }
  }
  const status = async (ref: string) => {
    const { order: found, details } = await order(ref)
    return paidWith(statusOf(found), details?.brand, details?.cardCountry)
  }

  return {
    /** Reads an order that does not exist: any answer but one about the keys means they were taken. */
    async check() {
      let text = ''
      const keeping = (async (url: string | URL, init?: RequestInit) => {
        const response = await send(url, init)
        text = await response.text()
        return new Response(text, { status: response.status })
      }) as Fetch
      try {
        await call('GET', '/order/1', undefined, keeping)
      } catch (error) {
        if (!(error instanceof GatewayRefused && (error.status === 404 || error.status === 400))) throw error
      }
      const code = (() => {
        try {
          return (JSON.parse(text) as Answer).resultCode
        } catch {
          return undefined
        }
      })()
      if (code === undefined || BAD_KEYS.includes(code))
        throw new GatewayRefused('noon did not take the keys')
    },
    async createPayment(input) {
      const answer = await call('POST', '/order', {
        apiOperation: 'INITIATE',
        order: {
          reference: input.paymentId,
          amount: noonAmount(input.amountFils),
          currency: 'AED',
          name:
            input.description
              .replace(/[^\p{L}\p{N} ._-]/gu, ' ')
              .trim()
              .slice(0, 50) || 'Payment',
          channel: 'web',
          category: values.category || 'pay',
        },
        configuration: { returnUrl: input.returnUrl, paymentAction: 'SALE', locale: input.language },
      })
      const id = answer.result?.order?.id
      const payUrl = answer.result?.checkoutData?.postUrl
      if (answer.resultCode !== 0 || !id || !payUrl?.startsWith('https://')) throw refused(answer)
      return { ref: String(id), payUrl }
    },
    status,
    async cancel(ref) {
      try {
        await call('POST', '/order', { apiOperation: 'CANCEL', order: { id: ref } })
      } catch (error) {
        // An order that is paid or over cannot be cancelled: ask what happened to it.
        if (!(error instanceof GatewayRefused)) throw error
      }
      return status(ref)
    },
    async refund({ ref, refundId, amountFils }) {
      const { transactions } = await order(ref)
      const before = transactions.find(
        (t) => t.type === 'REFUND' && t.status === 'SUCCESS' && t.transactionReference === refundId,
      )
      if (before) return { state: 'done', ref: before.id ?? refundId }
      const taken = transactions.find(
        (t) => (t.type === 'SALE' || t.type === 'CAPTURE') && t.status === 'SUCCESS',
      )
      const answer = await call('POST', '/order', {
        apiOperation: 'REFUND',
        order: { id: ref },
        transaction: {
          amount: noonAmount(amountFils),
          currency: 'AED',
          transactionReference: refundId,
          ...(taken?.id ? { targetTransactionIdentifier: taken.id } : {}),
        },
      })
      if (answer.resultCode === ALREADY_DONE) return { state: 'done', ref: refundId }
      const made = answer.result?.transaction
      if (made?.status === 'PENDING' || answer.result?.order?.status === 'PENDING') {
        throw new GatewayUnreachable('noon does not know yet what became of the refund')
      }
      if (answer.resultCode !== 0) return { state: 'failed', ref: refundId }
      if (made?.status === 'FAILED') return { state: 'failed', ref: made.id ?? refundId }
      if (made?.status !== 'SUCCESS') throw new GatewayUnreachable('noon did not say the refund happened')
      return { state: 'done', ref: made.id ?? refundId }
    },
    readCallback({ rawBody }) {
      const message = JSON.parse(rawBody) as { orderId?: number | string } | null
      const ref = String(message?.orderId ?? '')
      return /^\d+$/.test(ref) ? { ref, askAgain: true } : null
    },
  }
}

const company: GatewayCompany = {
  id: 'noon',
  name: { en: 'noon payments', ar: 'نون للمدفوعات' },
  kind: 'card',
  fields: [
    {
      key: 'businessId',
      label: { en: 'Business identifier', ar: 'معرّف المنشأة (Business identifier)' },
      hint: {
        en: 'Sent to you by noon when the account was opened',
        ar: 'ترسله لك نون عند فتح الحساب',
      },
      secret: false,
      need: 'pay',
    },
    {
      key: 'applicationId',
      label: { en: 'Application identifier', ar: 'معرّف التطبيق (Application identifier)' },
      hint: {
        en: 'Merchant Portal: Account Settings, Applications',
        ar: 'بوابة التاجر: Account Settings ثم Applications',
      },
      secret: false,
      need: 'pay',
    },
    {
      key: 'applicationKey',
      label: { en: 'Application key', ar: 'مفتاح التطبيق (Application key)' },
      hint: {
        en: 'Merchant Portal: Account Settings, Applications, key details. Test and live have their own. Add our address under Payment Settings, Webhook',
        ar: 'بوابة التاجر: Account Settings ثم Applications ثم تفاصيل المفتاح، وللتجربة والتشغيل مفتاحان مختلفان. أضف عنواننا في Payment Settings ثم Webhook',
      },
      secret: true,
      need: 'pay',
    },
    {
      key: 'category',
      label: { en: 'Order category', ar: 'فئة الطلبات (Order category)' },
      hint: {
        en: 'The category noon set up for your account. "pay" when left empty',
        ar: 'الفئة التي أعدّتها نون لحسابك، وعند تركها فارغة "pay"',
      },
      secret: false,
      need: 'optional',
    },
  ],
  addresses: ADDRESSES,
  can: {
    hostedPage: true,
    refunds: 'full_and_part',
    // The order is read first, and noon refuses a reference that already succeeded.
    repeatableRefunds: true,
    holdAndCapture: true,
    wallets: ['apple_pay', 'google_pay', 'samsung_pay'],
    payByLink: false,
    news: 'webhook',
    webhookByHand: true,
    payLater: false,
  },
  confirmed: false,
  sources: [
    'https://docs.noonpayments.com (payment-api/reference/get-order, refund, webhook/v1, test/postman-collection), search excerpts only, read 2027-01-02',
    'https://github.com/codebuglab/noon-payment-laravel and https://github.com/falyoun/nestjs-noon-payment (community libraries): header and INITIATE, read 2027-01-02',
    'https://github.com/alhusseen/NoonPayments (community library): addresses and credential, read 2027-01-02',
    'result.paymentDetails.brand and .cardCountry: docs.noonpayments.com get-order, search excerpts, and github.com/falyoun/nestjs-noon-payment NoonPaymentDetailsDto (community), seen 2027-01-02',
  ],
  connect,
}
export default company
