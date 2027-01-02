import { createPrivateKey, createPublicKey, createSign, createVerify } from 'node:crypto'
import { formatAed, parseAed } from '@mubinflow/core'
import { paidWith } from '../card.ts'
import {
  addressOf,
  BadSignature,
  callGateway,
  type Fetch,
  type GatewayAccount,
  type GatewayCompany,
  type GatewayDeps,
  GatewayRefused,
  type GatewayStatus,
  GatewayUnreachable,
  type PaymentGateway,
} from '../gateway.ts'

/**
 * PayBy (Abu Dhabi): its hosted payment page ("PAYPAGE"). Every request is signed with the venue's private key (RSA,
 * SHA-256, base64, header "sign"), and notifications are signed with PayBy's key for that venue. Amounts are dirhams
 * as numbers with decimals. Our reference is the payment id (merchantOrderNo). Never run against a real account.
 *
 * NOT CONFIRMED:
 * - the format of the keys as the portal hands them out: base64 DER with or without the PEM lines is read
 *   (PKCS#8 or PKCS#1 private, SPKI public);
 * - the casing of the fields inside "head" beyond the sample answer (applyStatus, code);
 * - whether a refund answered with status CREATED can still fail later;
 * - that the signature header arrives as "sign" or "Sign" only (headers are lower-cased here).
 * The documents ask a notification to be answered with {"response":"Success"}; our callback route answers {"ok":true},
 * so PayBy will send each one up to seven more times. That is harmless.
 */
const LIVE = 'https://api.payby.com/sgs/api'
const TEST = 'https://uat.test2pay.com/sgs/api'

interface Money {
  amount?: number | string
  currency?: string
}

interface Order {
  merchantOrderNo?: string
  status?: string
  totalAmount?: Money
  revoked?: boolean
  paymentInfo?: { cardInfo?: { brand?: string; issueCountry?: string } }
}

interface Answer {
  head?: { applyStatus?: string; code?: string | number }
  body?: {
    acquireOrder?: Order
    refundOrder?: { status?: string }
    interActionParams?: { tokenUrl?: string }
  }
}

/** Temporary trouble on their side, by the response codes: rate limit, unavailable, system error, timeout. */
const BUSY = ['402', '404', '500', '504']
const REFUND_ALREADY_MADE = '62017'
const NO_SUCH_ORDER = '62004'

const STATE: Record<string, GatewayStatus['state']> = {
  PAID_SUCCESS: 'paid',
  SETTLED: 'paid',
  FAILURE: 'failed',
}

const filsOf = (amount: unknown): number | null => {
  if (typeof amount !== 'string' && typeof amount !== 'number') return null
  try {
    return parseAed(String(amount).replace(/(\.\d\d)0+$/, '$1'))
  } catch {
    return null
  }
}

function statusOf(order: Order): GatewayStatus {
  // The order's own amount: a discount PayBy gives the payer changes what they paid, not what was asked.
  const amountFils = filsOf(order.totalAmount?.amount)
  const currency = order.totalAmount?.currency
  const status: GatewayStatus = {
    // Revoked: paid and then taken back.
    state: order.revoked ? 'failed' : (STATE[order.status ?? ''] ?? 'pending'),
    amountFils,
    ...(currency ? { currency } : {}),
  }
  const card = order.paymentInfo?.cardInfo
  // PayBy writes American Express as "AE".
  return paidWith(status, card?.brand === 'AE' ? 'amex' : card?.brand, card?.issueCountry)
}

const der = (key: string) => Buffer.from(key.replace(/-----[^-]+-----/g, '').replace(/\s/g, ''), 'base64')

function privateKeyOf(text: string) {
  for (const type of ['pkcs8', 'pkcs1'] as const) {
    try {
      return createPrivateKey({ key: der(text), format: 'der', type })
    } catch {
      // Try the other form.
    }
  }
  // Node's own message could quote the key.
  throw new GatewayRefused('The PayBy private key cannot be read')
}

export function paybyGateway(
  account: GatewayAccount,
  deps: Pick<GatewayDeps, 'send' | 'now'>,
): PaymentGateway {
  const { partnerId = '', privateKey = '', publicKey = '' } = account.values
  const address = addressOf(company, account)
  const send: Fetch = deps.send

  /** Returns the code with the answer: some refusals mean something to the caller. */
  const ask = async (path: string, bizContent: Record<string, unknown>) => {
    const body = JSON.stringify({ requestTime: deps.now.getTime(), bizContent })
    const answer = (await callGateway(send, `${address}${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'content-language': 'en',
        'partner-id': partnerId,
        sign: createSign('RSA-SHA256').update(body, 'utf8').sign(privateKeyOf(privateKey), 'base64'),
      },
      body,
    })) as Answer
    const code = String(answer.head?.code ?? '')
    const ok = answer.head?.applyStatus === 'SUCCESS' && code === '0'
    return { ok, code, body: answer.body ?? {} }
  }
  const refusal = (code: string) =>
    BUSY.includes(code)
      ? new GatewayUnreachable(`PayBy is busy (${code})`)
      : new GatewayRefused(`PayBy said no (${code || 'no code'})`)
  const call = async (path: string, bizContent: Record<string, unknown>) => {
    const answer = await ask(path, bizContent)
    if (!answer.ok) throw refusal(answer.code)
    return answer.body
  }
  const status = async (ref: string) => {
    const { acquireOrder } = await call('/acquire2/getOrder', { merchantOrderNo: ref })
    if (!acquireOrder) throw new GatewayUnreachable('PayBy did not show the order')
    return statusOf(acquireOrder)
  }
  const dirhams = (fils: number) => ({ amount: Number(formatAed(fils)), currency: 'AED' })

  return {
    async check() {
      // An order that does not exist: "no such order number" proves that the id and the key were taken.
      const answer = await ask('/acquire2/getOrder', { merchantOrderNo: 'mubinflow-key-check' })
      if (!answer.ok && answer.code !== NO_SUCH_ORDER) throw refusal(answer.code)
    },
    async createPayment(input) {
      const created = await call('/acquire2/placeOrder', {
        merchantOrderNo: input.paymentId,
        // Twelve characters at most.
        subject: input.description.slice(0, 12),
        totalAmount: dirhams(input.amountFils),
        paySceneCode: 'PAYPAGE',
        paySceneParams: { redirectUrl: input.successUrl },
        expiredTime: input.expiresAt.getTime(),
        notifyUrl: input.notifyUrl,
      })
      const payUrl = created.interActionParams?.tokenUrl
      if (!payUrl) throw new GatewayRefused('PayBy did not give a payment page')
      return { ref: input.paymentId, payUrl }
    },
    status,
    async cancel(ref) {
      // Only an order nobody paid can be cancelled: either way, ask what it is now.
      const answer = await ask('/acquire2/cancelOrder', { merchantOrderNo: ref })
      if (!answer.ok && BUSY.includes(answer.code)) throw refusal(answer.code)
      return status(ref)
    },
    async refund({ ref, refundId, amountFils }) {
      let answer = await ask('/acquire2/refund/placeOrder', {
        refundMerchantOrderNo: refundId,
        originMerchantOrderNo: ref,
        amount: dirhams(amountFils),
      })
      // Sent before: PayBy made it once and says what became of it.
      if (!answer.ok && answer.code === REFUND_ALREADY_MADE) {
        answer = await ask('/acquire2/refund/getOrder', { refundMerchantOrderNo: refundId })
        if (!answer.ok) throw new GatewayUnreachable('PayBy could not show the earlier refund')
      }
      if (!answer.ok) throw refusal(answer.code)
      const state = answer.body.refundOrder?.status
      if (!state) throw new GatewayUnreachable('PayBy did not say what became of the refund')
      return { state: state === 'FAILURE' ? 'failed' : 'done', ref: refundId }
    },
    readCallback({ rawBody, headers }) {
      const signature = headers.sign
      let proven = false
      if (publicKey && typeof signature === 'string') {
        try {
          const key = createPublicKey({ key: der(publicKey), format: 'der', type: 'spki' })
          proven = createVerify('RSA-SHA256').update(rawBody, 'utf8').verify(key, signature, 'base64')
        } catch {
          proven = false
        }
      }
      if (!proven) throw new BadSignature()
      const message = JSON.parse(rawBody) as { notify_id?: string; acquireOrder?: Order }
      const order = message.acquireOrder
      // Notifications about refunds carry no order.
      if (!order?.merchantOrderNo) return null
      return {
        ref: order.merchantOrderNo,
        eventId: message.notify_id ?? `${order.merchantOrderNo}:${order.status}`,
        ...statusOf(order),
      }
    },
  }
}

const company: GatewayCompany = {
  id: 'payby',
  name: { en: 'PayBy', ar: 'باي باي' },
  kind: 'card',
  fields: [
    {
      key: 'partnerId',
      label: { en: 'Merchant ID (Partner-Id)', ar: 'رقم التاجر (Partner-Id)' },
      hint: { en: 'b.payby.com, your merchant account', ar: 'من b.payby.com في حساب التاجر' },
      secret: false,
      need: 'pay',
    },
    {
      key: 'privateKey',
      label: { en: 'Your private key', ar: 'مفتاحك الخاص (Private key)' },
      hint: {
        en: 'b.payby.com, Management, API key. Also set the IP whitelist there, or requests are refused',
        ar: 'من b.payby.com ثم Management ثم API key. اضبط هناك قائمة عناوين IP المسموحة وإلا رُفضت الطلبات',
      },
      secret: true,
      need: 'pay',
    },
    {
      key: 'publicKey',
      label: { en: "PayBy's public key", ar: 'المفتاح العام لشركة باي باي' },
      hint: {
        en: 'Downloaded from the same API key page',
        ar: 'يُحمَّل من صفحة API key نفسها',
      },
      secret: false,
      need: 'callback',
    },
  ],
  addresses: { test: TEST, live: LIVE },
  can: {
    hostedPage: true,
    refunds: 'full_and_part',
    repeatableRefunds: true,
    holdAndCapture: false,
    wallets: [],
    payByLink: false,
    news: 'webhook',
    payLater: false,
  },
  callbackAnswer: { response: 'Success' },
  confirmed: false,
  sources: [
    "PayBy's developer documentation, its own repository github.com/PayBy/payby-developer-doc (create, retrieve, cancel, refund, notification, response codes), read 2027-01-02",
    'paymentInfo.cardInfo.brand: the same repository (commit d895379, _card-info.mdx, retrieve-order-detail.mdx), seen 2027-01-02',
    'paymentInfo.cardInfo.issueCountry: developers.payby.com and developers.botim.money order pages, search excerpts only, seen 2027-01-02',
  ],
  connect: (account, deps) => paybyGateway(account, deps),
}
export default company
