import { createHash, createHmac } from 'node:crypto'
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
 * Amazon Payment Services (formerly PayFort): the guest's browser posts a signed form to the payment page
 * (redirection), and everything else is a signed JSON call to paymentApi. Never run against the real service.
 *
 * Not confirmed from a current source:
 * - The status and message codes, the parameter tables of CHECK_STATUS (transaction_status, captured_amount) and
 *   the 40-character limit of merchant_reference come from a copy of PayFort's older documentation.
 * - That "not found" for a guest who has not paid yet is message code 036.
 * - That a refusal is answered with HTTP 200, and whether such an answer is signed.
 * - CHECK_STATUS returns no currency, so none is reported.
 * - No way to close or time out a payment page was found, and none that a repeated refund pays once.
 */

const PAGE = {
  test: 'https://sbcheckout.payfort.com/FortAPI/paymentPage',
  live: 'https://checkout.payfort.com/FortAPI/paymentPage',
}
const ADDRESSES = {
  test: 'https://sbpaymentservices.payfort.com/FortAPI/paymentApi',
  live: 'https://paymentservices.payfort.com/FortAPI/paymentApi',
}

type Params = Record<string, unknown>

/** Parameters sorted by name, written "name=value" with nothing between, with the phrase before and after. */
export function apsSignature(params: Params, phrase: string, type = 'sha256'): string {
  const text = Object.keys(params)
    .filter((key) => key !== 'signature')
    .sort()
    .map((key) => `${key}=${String(params[key])}`)
    .join('')
  const wrapped = `${phrase}${text}${phrase}`
  const algorithm = type.endsWith('512') ? 'sha512' : 'sha256'
  const hash = type.startsWith('hmac') ? createHmac(algorithm, phrase) : createHash(algorithm)
  return hash.update(wrapped).digest('hex')
}

/** response_code is the status (2 digits) followed by the message (3 digits). */
const messageOf = (body: Params) => String(body.response_code ?? '').slice(2)
/** Technical problem, technical error, confirmation not received: nobody knows what happened. */
const UNSURE = new Set(['006', '051', '777'])

const number = (value: unknown) => (/^\d+$/.test(String(value ?? '')) ? Number(value) : null)

/** The statuses that only follow money that was taken: purchase, capture and refund. */
const TAKEN = new Set(['04', '05', '06', '07'])

function statusOf(body: Params): GatewayStatus {
  const last = String(body.transaction_status ?? '')
  const captured = number(body.captured_amount)
  if (last === '14' || (TAKEN.has(last) && captured !== null && captured > 0)) {
    return { state: 'paid', amountFils: captured }
  }
  const unsure = UNSURE.has(String(body.transaction_code ?? '').slice(2))
  return { state: last === '13' && !unsure ? 'failed' : 'pending', amountFils: null }
}

function read(raw: string): Params {
  if (raw.trimStart().startsWith('{')) return JSON.parse(raw) as Params
  return Object.fromEntries(new URLSearchParams(raw))
}

function connect(account: GatewayAccount, { send }: GatewayDeps): PaymentGateway {
  const { values } = account
  const shaType = values.shaType || 'sha256'
  const sign = (params: Params) => apsSignature(params, values.requestPhrase ?? '', shaType)
  const proven = (body: Params) =>
    Boolean(values.responsePhrase) &&
    typeof body.signature === 'string' &&
    sameSignature(body.signature.toLowerCase(), apsSignature(body, values.responsePhrase ?? '', shaType))
  const merchant = () => ({
    access_code: values.accessCode ?? '',
    merchant_identifier: values.merchantIdentifier ?? '',
  })
  const call = async (params: Record<string, string>) => {
    const request = { ...params, ...merchant(), language: 'en' }
    const body = await callGateway(send, addressOf(company, account), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...request, signature: sign(request) }),
    })
    if (!body.response_code) throw new GatewayUnreachable('Amazon Payment Services answered no response code')
    return body
  }
  /** A refusal comes with HTTP 200. The code says which, and carries no key. */
  const refused = (body: Params) =>
    new GatewayRefused(`Amazon Payment Services answered ${String(body.response_code)}`)
  const trusted = (body: Params) => {
    if (!proven(body)) throw new GatewayRefused('The answer of Amazon Payment Services is not signed rightly')
    return body
  }

  /** Null: the company has no such order. */
  const query = async (ref: string): Promise<Params | null> => {
    const body = await call({ query_command: 'CHECK_STATUS', merchant_reference: ref })
    if (messageOf(body) === '036') return null
    if (UNSURE.has(messageOf(body))) {
      throw new GatewayUnreachable('Amazon Payment Services had a technical problem')
    }
    if (String(body.status) !== '12') throw refused(body)
    trusted(body)
    if (body.merchant_reference !== ref) {
      throw new GatewayUnreachable('Amazon Payment Services answered about another order')
    }
    return body
  }
  const status = async (ref: string): Promise<GatewayStatus> => {
    const body = await query(ref)
    return body ? statusOf(body) : { state: 'pending', amountFils: null }
  }

  return {
    async check() {
      const body = await call({ query_command: 'CHECK_STATUS', merchant_reference: 'check-of-the-keys' })
      // "Not found" proves the keys were taken, if the answer is signed with the response phrase we hold.
      if (messageOf(body) !== '036' && String(body.status) !== '12') throw refused(body)
      trusted(body)
    },
    async createPayment(input) {
      const params: Record<string, string> = {
        command: 'PURCHASE',
        ...merchant(),
        merchant_reference: input.paymentId,
        // AED has two decimals, so the smallest unit is the fils.
        amount: String(input.amountFils),
        currency: 'AED',
        language: input.language,
        // Required by the company. Guests do not give one, so the venue's own is sent.
        customer_email: values.customerEmail ?? '',
        return_url: input.returnUrl,
        order_description:
          input.description
            .replace(/[^\p{L}\p{N} ._-]/gu, ' ')
            .trim()
            .slice(0, 150) || 'Payment',
      }
      return {
        ref: input.paymentId,
        page: {
          kind: 'post',
          action: account.testMode ? PAGE.test : PAGE.live,
          fields: { ...params, signature: sign(params) },
        },
      }
    },
    status,
    // There is no call that closes a payment page.
    cancel: status,
    async refund({ ref, refundId, amountFils }) {
      const body = await call({
        command: 'REFUND',
        merchant_reference: ref,
        maintenance_reference: refundId,
        amount: String(amountFils),
        currency: 'AED',
      })
      const state = String(body.status)
      if (state === '06') {
        if (!proven(body)) {
          throw new GatewayUnreachable('The refund answer of Amazon Payment Services is not signed rightly')
        }
        return { state: 'done', ref: refundId }
      }
      if (UNSURE.has(messageOf(body))) {
        throw new GatewayUnreachable('Amazon Payment Services had a technical problem')
      }
      if (state === '07') return { state: 'failed', ref: refundId }
      if (state === '00') throw refused(body)
      // Uncertain, pending, on hold and anything else.
      throw new GatewayUnreachable(`Amazon Payment Services answered ${String(body.response_code)}`)
    },
    readCallback({ rawBody }) {
      const body = read(rawBody)
      if (!proven(body)) throw new BadSignature()
      const ref = String(body.merchant_reference ?? '')
      if (!ref) return null
      const state = String(body.status ?? '')
      // Messages about money given back or moved carry that amount, not what the guest paid.
      if (TAKEN.has(state) || state === '08' || state === '09') return null
      const unsure = UNSURE.has(messageOf(body))
      if (unsure || (state !== '14' && state !== '13')) return { ref, askAgain: true }
      return {
        ref,
        eventId: `${String(body.fort_id ?? ref)}:${String(body.response_code)}`,
        state: state === '14' ? 'paid' : 'failed',
        amountFils: number(body.amount),
        ...(body.currency ? { currency: String(body.currency).toUpperCase() } : {}),
      }
    },
  }
}

const company: GatewayCompany = {
  id: 'amazon_payment_services',
  name: { en: 'Amazon Payment Services', ar: 'خدمات الدفع من أمازون' },
  kind: 'card',
  fields: [
    {
      key: 'merchantIdentifier',
      label: { en: 'Merchant identifier', ar: 'معرّف التاجر' },
      hint: {
        en: 'Back office: Integration Settings, Security Settings',
        ar: 'لوحة التحكم: Integration Settings ثم Security Settings',
      },
      secret: false,
      need: 'pay',
    },
    {
      key: 'accessCode',
      label: { en: 'Access code', ar: 'رمز الدخول (Access code)' },
      hint: {
        en: 'Back office: Integration Settings, Security Settings',
        ar: 'لوحة التحكم: Integration Settings ثم Security Settings',
      },
      secret: true,
      need: 'pay',
    },
    {
      key: 'requestPhrase',
      label: { en: 'SHA request phrase', ar: 'عبارة توقيع الطلبات (SHA request phrase)' },
      hint: {
        en: 'Back office: Integration Settings, Security Settings',
        ar: 'لوحة التحكم: Integration Settings ثم Security Settings',
      },
      secret: true,
      need: 'pay',
    },
    {
      key: 'responsePhrase',
      label: { en: 'SHA response phrase', ar: 'عبارة توقيع الردود (SHA response phrase)' },
      hint: {
        en: 'Back office: Integration Settings, Security Settings. Enter our address under Technical Settings, as both transaction feedback URLs',
        ar: 'لوحة التحكم: Integration Settings ثم Security Settings. أدخل عنواننا في Technical Settings لرابطي Transaction Feedback كليهما',
      },
      secret: true,
      need: 'pay',
    },
    {
      key: 'shaType',
      label: { en: 'SHA type', ar: 'نوع التوقيع (SHA type)' },
      hint: {
        en: 'The one chosen in Security Settings. SHA-256 when left empty',
        ar: 'النوع المختار في Security Settings، وعند تركه فارغًا SHA-256',
      },
      secret: false,
      need: 'optional',
      options: [
        { value: 'sha256', label: { en: 'SHA-256', ar: 'SHA-256' } },
        { value: 'sha512', label: { en: 'SHA-512', ar: 'SHA-512' } },
        { value: 'hmac256', label: { en: 'HMAC-256', ar: 'HMAC-256' } },
        { value: 'hmac512', label: { en: 'HMAC-512', ar: 'HMAC-512' } },
      ],
    },
    {
      key: 'customerEmail',
      label: { en: 'Email sent with payments', ar: 'البريد الإلكتروني المرسل مع المدفوعات' },
      hint: {
        en: "The company requires a customer email and guests give none: use an address of the venue's own",
        ar: 'تشترط الشركة بريد العميل ولا يقدمه الضيوف: استخدم بريدًا خاصًا بالمنشأة',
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
    wallets: [],
    payByLink: true,
    news: 'webhook',
    webhookByHand: true,
    payLater: false,
  },
  confirmed: false,
  sources: [
    'https://github.com/payfort/payfort-php-sdk (amazonpaymentservices/aps-php-sdk 2.0.0): signature, addresses, parameters, read 2027-01-02',
    'https://github.com/payfort/magento2-payfort (2.6.5): response codes, check status, refund, HMAC types, read 2027-01-02',
    "https://github.com/bhaskarndas/payfortdoc (unofficial copy of PayFort's documentation): codes and parameter tables, read 2027-01-02",
  ],
  connect,
}
export default company
