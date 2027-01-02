import { createDecipheriv } from 'node:crypto'
import { formatAed, parseAed } from '@mubinflow/core'
import { paidWith } from '../card.ts'
import {
  addressOf,
  BadSignature,
  callGateway,
  type Fetch,
  type GatewayAccount,
  type GatewayCompany,
  GatewayRefused,
  type GatewayStatus,
  GatewayUnreachable,
  type PaymentGateway,
} from '../gateway.ts'

/**
 * HyperPay's COPYandPAY on the Open Payment Platform (OPPWA). The guest types the card into the company's own widget;
 * our reference is the payment id (merchantTransactionId), and what became of it is read from the transaction report.
 * Never run against a real account.
 *
 * NOT CONFIRMED from a document of the company (its documentation host could not be read):
 * - whether a live account insists on customer.email and billing.* fields, which we do not send;
 * - that notificationUrl in the checkout is honoured (HyperPay's own plugin sends the field);
 * - the webhook body: both plain hex and {"encryptedBody": hex} are read;
 * - whether a declined checkout can still be tried again;
 * - the script's integrity value (PCI DSS 4), which the official plugins of ACI add to the widget's script tag and
 *   this page cannot: a live account that demands it will refuse the script;
 * - result codes of the report itself other than 700.400.580 ("cannot find transaction").
 */
const LIVE = 'https://eu-prod.oppwa.com'
const TEST = 'https://eu-test.oppwa.com'

// Result code groups as ACI's own WooCommerce plugin sorts them.
const SUCCESS = /^(000\.000\.|000\.100\.1|000\.[36]|000\.400\.1[12]0)/
const PENDING = /^(000\.200|800\.400\.5|100\.400\.500)/
// "Succeeded, look at it by hand" (000.400.0xx, 000.400.100) is in neither group: pending, never booked by itself.
const REJECTED = [
  /^(000\.400\.1[0-9][1-9]|000\.400\.2)/,
  /^(800\.[17]00|800\.800\.[123])/,
  /^(900\.[1234]00|000\.400\.030)/,
  /^(800\.[56]|999\.|600\.1|800\.800\.[84])/,
  /^(100\.39[765]|300\.100\.100)/,
  /^(100\.400\.[0-3]|100\.380\.100|100\.380\.11|100\.380\.[45])/,
  /^(800\.400\.[12]|100\.390|800\.[32]|800\.1[123456]0)/,
  /^(600\.[23]|500\.[12]|800\.121|100\.[13]50|100\.250|100\.360)/,
  /^(700\.[1345][05]0|200\.[123]|100\.[53][07]|800\.900|100\.[69]00\.500)/,
  /^(100\.800|100\.700|100\.900|100\.100|100\.2[01]|100\.55)/,
]
const NO_SUCH_TRANSACTION = '700.400.580'
const THROTTLED = '800.120.100'

const rejected = (code: string) => REJECTED.some((pattern) => pattern.test(code))

interface Transaction {
  id?: string
  paymentType?: string
  amount?: string
  currency?: string
  merchantTransactionId?: string
  paymentBrand?: string
  timestamp?: string
  result?: { code?: string }
}

interface Answer extends Transaction {
  payments?: Transaction[]
}

const filsOf = (amount: unknown): number | null => {
  if (typeof amount !== 'string' && typeof amount !== 'number') return null
  try {
    return parseAed(String(amount).replace(/(\.\d\d)0+$/, '$1'))
  } catch {
    return null
  }
}

/** 000.100.1xx: accepted by a system in test mode. On a live account it is not money. */
const TEST_ONLY = /^000\.100\.1/
const succeeded = (code: string, testMode: boolean) =>
  SUCCESS.test(code) && (testMode || !TEST_ONLY.test(code))

const paidOne = (transactions: Transaction[], testMode: boolean) =>
  transactions.find((t) => succeeded(t.result?.code ?? '', testMode))

function statusOf(transactions: Transaction[], testMode: boolean): GatewayStatus {
  // Only the charges themselves: refunds and reversals say nothing about whether it was paid.
  const debits = transactions.filter((t) => t.paymentType === 'DB')
  const paid = paidOne(debits, testMode)
  if (paid) {
    const status: GatewayStatus = {
      state: 'paid',
      amountFils: filsOf(paid.amount),
      ...(paid.currency ? { currency: paid.currency } : {}),
    }
    // No field for the country that issued the card could be confirmed.
    return paidWith(status, paid.paymentBrand)
  }
  const failed = debits.length > 0 && debits.every((t) => rejected(t.result?.code ?? ''))
  return { state: failed ? 'failed' : 'pending', amountFils: null }
}

export function hyperpayGateway(
  account: GatewayAccount,
  send: Fetch,
  address: string = addressOf(company, account),
): PaymentGateway {
  const { secretKey = '', entityId = '', webhookSecret = '' } = account.values
  const testFields: Record<string, string> = account.testMode ? { testMode: 'EXTERNAL' } : {}

  /** A refusal comes with an HTTP error and a result code in the body; the code says whether it is only busy. */
  const call = async (path: string, form?: Record<string, string>): Promise<Answer> => {
    let body = ''
    const spy = (async (url: string, init: RequestInit) => {
      const response = await send(url, init)
      body = await response.clone().text()
      return response
    }) as unknown as Fetch
    try {
      return (await callGateway(spy, `${address}${path}`, {
        method: form ? 'POST' : 'GET',
        headers: {
          authorization: `Bearer ${secretKey}`,
          ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
        },
        ...(form ? { body: new URLSearchParams(form).toString() } : {}),
      })) as Answer
    } catch (error) {
      if (!(error instanceof GatewayRefused)) throw error
      if (body.includes(THROTTLED)) throw new GatewayUnreachable('HyperPay asked us to wait')
      if (body.includes(NO_SUCH_TRANSACTION)) return { result: { code: NO_SUCH_TRANSACTION } }
      throw error
    }
  }

  const report = async (ref: string): Promise<Transaction[]> => {
    const answer = await call(
      `/v1/query?${new URLSearchParams({ entityId, merchantTransactionId: ref }).toString()}`,
    )
    if (Array.isArray(answer.payments)) return answer.payments
    const code = answer.result?.code ?? ''
    if (code === NO_SUCH_TRANSACTION) return []
    if (code === THROTTLED) throw new GatewayUnreachable('HyperPay asked us to wait')
    if (rejected(code)) throw new GatewayRefused(`HyperPay refused the question (${code})`)
    throw new GatewayUnreachable(`HyperPay answered without a result (${code || 'no code'})`)
  }
  const status = async (ref: string) => statusOf(await report(ref), account.testMode)

  return {
    async check() {
      // A payment that does not exist: "cannot find transaction" proves that token and entity id were taken.
      await report('00000000-0000-0000-0000-000000000000')
    },
    async createPayment(input) {
      const created = await call('/v1/checkouts', {
        entityId,
        amount: formatAed(input.amountFils),
        currency: 'AED',
        paymentType: 'DB',
        merchantTransactionId: input.paymentId,
        notificationUrl: input.notifyUrl,
        ...testFields,
      })
      const code = created.result?.code ?? ''
      if (!created.id || !PENDING.test(code)) {
        throw new GatewayRefused(`HyperPay did not open a checkout (${code || 'no code'})`)
      }
      return {
        ref: input.paymentId,
        page: {
          kind: 'widget',
          script: `${address}/v1/paymentWidgets.js?checkoutId=${encodeURIComponent(created.id)}`,
          brands: account.values.brands || 'VISA MASTER',
        },
      }
    },
    status,
    // There is no call that closes a checkout; it runs out by itself after about half an hour.
    cancel: status,
    async refund({ ref, refundId, amountFils }) {
      const paid = paidOne(
        (await report(ref)).filter((t) => t.paymentType === 'DB'),
        account.testMode,
      )
      if (!paid?.id) throw new GatewayRefused('HyperPay has no paid transaction for this payment')
      const answer = await call(`/v1/payments/${encodeURIComponent(paid.id)}`, {
        entityId,
        amount: formatAed(amountFils),
        currency: 'AED',
        paymentType: 'RF',
        merchantTransactionId: refundId,
        ...testFields,
      })
      const code = answer.result?.code ?? ''
      if (SUCCESS.test(code)) return { state: 'done', ref: answer.id ?? refundId }
      if (rejected(code)) return { state: 'failed', ref: answer.id ?? refundId }
      throw new GatewayUnreachable(`HyperPay has not decided about the refund (${code || 'no code'})`)
    },
    readCallback({ rawBody, headers }) {
      const message = decrypt(webhookSecret, rawBody, headers) as {
        type?: string
        payload?: Transaction
      }
      const payment = message.payload
      if (message.type !== 'PAYMENT' || payment?.paymentType !== 'DB' || !payment.merchantTransactionId) {
        return null
      }
      const ref = payment.merchantTransactionId
      const code = payment.result?.code ?? ''
      // A decline may not be the last word on this checkout: the report says what is.
      if (!succeeded(code, account.testMode)) return { ref, askAgain: true }
      return { eventId: `${payment.id}:${code}`, ref, ...statusOf([payment], account.testMode) }
    },
  }
}

/**
 * Notifications are encrypted, not signed: AES-256-GCM with the webhook's key, IV and tag in two headers, all hex.
 * That the tag proves out is the proof that the company sent it.
 */
function decrypt(
  secret: string,
  rawBody: string,
  headers: Record<string, string | string[] | undefined>,
): unknown {
  const iv = headers['x-initialization-vector']
  const tag = headers['x-authentication-tag']
  if (!/^[0-9a-f]{64}$/i.test(secret) || typeof iv !== 'string' || typeof tag !== 'string') {
    throw new BadSignature()
  }
  let text: string
  try {
    const hex = rawBody.trim().startsWith('{')
      ? String((JSON.parse(rawBody) as { encryptedBody?: unknown }).encryptedBody ?? '')
      : rawBody.trim()
    const authTag = Buffer.from(tag, 'hex')
    // A shortened tag would be far easier to forge.
    if (authTag.length !== 16) throw new BadSignature()
    const decipher = createDecipheriv('aes-256-gcm', Buffer.from(secret, 'hex'), Buffer.from(iv, 'hex'), {
      authTagLength: 16,
    })
    decipher.setAuthTag(authTag)
    text = Buffer.concat([decipher.update(Buffer.from(hex, 'hex')), decipher.final()]).toString('utf8')
  } catch {
    throw new BadSignature()
  }
  return JSON.parse(text)
}

const company: GatewayCompany = {
  id: 'hyperpay',
  name: { en: 'HyperPay', ar: 'هايبر باي' },
  kind: 'card',
  fields: [
    {
      key: 'secretKey',
      label: { en: 'Access token', ar: 'رمز الوصول (Access token)' },
      hint: {
        en: 'HyperPay BackOffice, under the API credentials of your account, or sent by HyperPay support',
        ar: 'من لوحة HyperPay BackOffice ضمن بيانات ربط الحساب، أو من دعم هايبر باي',
      },
      secret: true,
      need: 'pay',
    },
    {
      key: 'entityId',
      shape: '[0-9a-fA-F]{32}',
      label: { en: 'Entity ID (AED cards)', ar: 'معرّف القناة Entity ID (بطاقات بالدرهم)' },
      hint: {
        en: 'The channel of your account that takes AED cards, shown beside the access token',
        ar: 'قناة حسابك التي تقبل البطاقات بالدرهم، وتظهر بجانب رمز الوصول',
      },
      secret: false,
      need: 'pay',
    },
    {
      key: 'webhookSecret',
      shape: '[0-9a-fA-F]{64}',
      label: { en: 'Webhook decryption key', ar: 'مفتاح فك تشفير الإشعارات' },
      hint: {
        en: '64 characters. BackOffice, Webhooks: add our address there, or ask HyperPay support to do it',
        ar: '64 حرفاً. من BackOffice ثم Webhooks: أضف عنواننا هناك أو اطلب ذلك من دعم هايبر باي',
      },
      secret: true,
      need: 'callback',
    },
    {
      key: 'brands',
      label: { en: 'Cards on the payment page', ar: 'البطاقات في صفحة الدفع' },
      hint: {
        en: 'Only what HyperPay switched on for this Entity ID',
        ar: 'فقط ما فعّلته هايبر باي لهذه القناة',
      },
      secret: false,
      need: 'optional',
      options: [
        { value: 'VISA MASTER', label: { en: 'Visa and Mastercard', ar: 'فيزا وماستركارد' } },
        {
          value: 'VISA MASTER AMEX',
          label: { en: 'Visa, Mastercard and American Express', ar: 'فيزا وماستركارد وأمريكان إكسبريس' },
        },
      ],
    },
  ],
  addresses: { test: TEST, live: LIVE },
  can: {
    hostedPage: true,
    refunds: 'full_and_part',
    repeatableRefunds: false,
    holdAndCapture: true,
    wallets: [],
    payByLink: false,
    news: 'webhook',
    webhookByHand: true,
    payLater: false,
  },
  confirmed: false,
  sources: [
    'HyperPay\'s WooCommerce plugin "hyperpay-gateways" 5.0.0 (mirror github.com/common-repository/hyperpay-gateways), read 2027-01-02',
    "HyperPay's Magento 2 plugin (github.com/HyperpayOpenSource/Magento-2-Plugin), read 2027-01-02",
    "ACI's WooCommerce plugin (github.com/ACI-plugin/aci-woo-commerce): result codes, refund, webhook decryption, read 2027-01-02",
    "paymentBrand of a transaction: ACI's WooCommerce plugin above (commit 80cea75), seen 2027-01-02",
  ],
  connect: (account, { send }) => hyperpayGateway(account, send),
}
export default company
