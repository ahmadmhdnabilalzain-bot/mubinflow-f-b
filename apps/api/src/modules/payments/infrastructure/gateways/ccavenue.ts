import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { formatAed, parseAed } from '@mubinflow/core'
import { cardSeen, paidWith } from '../card.ts'
import {
  addressOf,
  type GatewayAccount,
  type GatewayCompany,
  type GatewayDeps,
  GatewayRefused,
  type GatewayStatus,
  GatewayUnreachable,
  type PaymentGateway,
  requestGateway,
} from '../gateway.ts'

/*
 * CCAvenue UAE. The guest's browser posts an encrypted order to CCAvenue's page; the server then asks the order status
 * API. Never run against a real account.
 *
 * From CCAvenue's own kit: AES-128-CBC with the MD5 of the working key, the fixed IV 00..0f, hex text; the form fields
 * encRequest and access_code; the path /transaction/transaction.do?command=initiateTransaction; encResp coming back.
 * From CCAvenue's API guide 1.2 (a copy on another site, written for India): enc_request, command, request_type,
 * version, the status/enc_response/enc_error_code reply, orderStatusTracker, the order status words, error 51308.
 *
 * NOT CONFIRMED from a source of CCAvenue's own:
 * - both UAE hosts (secure.ccavenue.ae and login.ccavenue.ae), and that the test account uses the same ones;
 * - that the UAE platform still uses this encryption, and that its API answers as the India guide says;
 * - the reply being written as "status=0&enc_response=…" (JSON is read too);
 * - the field names of refundOrder (reference_no, refund_amount, refund_ref_no) and where refund_status sits in its
 *   answer; whether a second part refund of the same order is taken;
 * - the spelling of the currency field in a status answer (the guide's sample says order_currncy);
 * - the limit of 30 letters and digits on order_id.
 */

const API = 'https://login.ccavenue.ae/apis/servlet/DoWebTrans'
const FORM_PATH = '/transaction/transaction.do?command=initiateTransaction'
const ADDRESS = 'https://secure.ccavenue.ae'
const IV = Buffer.from([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15])
/** "No matching records": the guest has not sent the form, so there is no order to ask about yet. */
const NO_SUCH_ORDER = '51308'

const keyOf = (workingKey: string) => createHash('md5').update(workingKey).digest()

export function ccavenueEncrypt(text: string, workingKey: string): string {
  const cipher = createCipheriv('aes-128-cbc', keyOf(workingKey), IV)
  return Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]).toString('hex')
}

/** Throws when the text is not something this key encrypted. */
export function ccavenueDecrypt(hex: string, workingKey: string): string {
  const clean = hex.trim()
  if (!/^(?:[0-9a-f]{32})+$/i.test(clean)) throw new Error('Not an encrypted text')
  const decipher = createDecipheriv('aes-128-cbc', keyOf(workingKey), IV)
  const plain = Buffer.concat([decipher.update(clean, 'hex'), decipher.final()]).toString('utf8')
  return plain.replace(/\0+$/, '')
}

/** CCAvenue takes 30 letters and digits; an id of ours is 36 characters with dashes. Base 36 keeps all of it. */
export function ccavenueOrderId(id: string): string {
  const hex = id.replaceAll('-', '')
  if (/^[0-9a-f]{32}$/i.test(hex)) return BigInt(`0x${hex}`).toString(36).padStart(25, '0')
  return id.replace(/[^a-z0-9]/gi, '').slice(0, 30)
}

type Fields = Record<string, unknown>

const text = (value: unknown) => (typeof value === 'string' || typeof value === 'number' ? String(value) : '')

/** An answer is the fields themselves, or one object around them. */
function unwrapped(value: unknown): Fields {
  if (!value || typeof value !== 'object')
    throw new GatewayUnreachable('CCAvenue answered something unreadable')
  const entries = Object.values(value)
  const only = entries.length === 1 ? entries[0] : null
  return only && typeof only === 'object' ? (only as Fields) : (value as Fields)
}

const STATE: Record<string, GatewayStatus['state']> = {
  Shipped: 'paid',
  Unsuccessful: 'failed',
  Aborted: 'failed',
  'Auto-Cancelled': 'failed',
  // Everything else waits. "Successful" too: it is money held until the order is confirmed, which can still lapse.
}

const PENDING: GatewayStatus = { state: 'pending', amountFils: null }

function statusOf(order: Fields): GatewayStatus {
  let amountFils: number | null = null
  try {
    amountFils = parseAed(text(order.order_amt))
  } catch {
    // Left unknown.
  }
  const currency = text(order.order_currncy ?? order.order_currency).toUpperCase()
  const state = STATE[text(order.order_status)] ?? 'pending'
  const status: GatewayStatus = {
    // Paid without a readable amount cannot be compared with what was asked for, so it is not believed.
    state: state === 'paid' && amountFils === null ? 'pending' : state,
    amountFils,
    ...(currency ? { currency } : {}),
  }
  // The name can also be a bank's, for a payment without a card: only a scheme we know is believed.
  const name = text(order.order_card_name)
  const known = cardSeen(name)?.scheme
  return paidWith(status, known && known !== 'other' ? name : undefined)
}

function connect({ values, testMode }: GatewayAccount, { send }: GatewayDeps): PaymentGateway {
  const merchantId = values.merchantId ?? ''
  const accessCode = values.accessCode ?? ''
  const workingKey = values.workingKey ?? ''

  /** One API command. Gives the decrypted answer, or the error code when CCAvenue has no such order. */
  async function call(command: string, request: Fields): Promise<Fields | 'no_order'> {
    const reply = (
      await requestGateway(send, API, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          enc_request: ccavenueEncrypt(JSON.stringify(request), workingKey),
          access_code: accessCode,
          command,
          request_type: 'JSON',
          response_type: 'JSON',
          version: '1.2',
        }).toString(),
      })
    ).trim()

    const refused = (code: string) => {
      if (code === NO_SUCH_ORDER) return 'no_order' as const
      // Only the number: the text beside it may repeat what was sent.
      const shown = /^\d{1,8}$/.test(code) ? ` (error ${code})` : ''
      throw new GatewayRefused(`CCAvenue refused the request${shown}`)
    }

    let outer: Fields
    try {
      outer = reply.startsWith('{') ? JSON.parse(reply) : Object.fromEntries(new URLSearchParams(reply))
    } catch {
      throw new GatewayUnreachable('CCAvenue answered something unreadable')
    }
    if (text(outer.status) === '1') return refused(text(outer.enc_error_code).trim())
    if (text(outer.status) !== '0') throw new GatewayUnreachable('CCAvenue answered something unreadable')

    let inner: Fields
    try {
      inner = unwrapped(JSON.parse(ccavenueDecrypt(text(outer.enc_response), workingKey)))
    } catch {
      throw new GatewayUnreachable('CCAvenue answered something unreadable')
    }
    if (text(inner.status) === '1') return refused(text(inner.error_code).trim())
    return inner
  }

  const lookUp = (ref: string) => call('orderStatusTracker', { order_no: ref })

  const status = async (ref: string) => {
    const order = await lookUp(ref)
    return order === 'no_order' ? PENDING : statusOf(order)
  }

  return {
    async check() {
      // Only right keys get as far as "no such order".
      await lookUp(`check${randomBytes(8).toString('hex')}`)
    },
    async createPayment(input) {
      const ref = ccavenueOrderId(input.paymentId)
      // The kit joins the values with "&" as they are, so a value must not hold one.
      const order = {
        merchant_id: merchantId,
        order_id: ref,
        currency: 'AED',
        amount: formatAed(input.amountFils),
        redirect_url: input.returnUrl,
        cancel_url: `${input.returnUrl}?cancelled=1`,
        language: 'EN',
      }
      const joined = Object.entries(order)
        .map(([name, value]) => `${name}=${value.replaceAll('&', ' ')}`)
        .join('&')
      return {
        ref,
        page: {
          kind: 'post',
          action: `${addressOf(company, { values, testMode })}${FORM_PATH}`,
          fields: { encRequest: ccavenueEncrypt(joined, workingKey), access_code: accessCode },
        },
      }
    },
    status,
    // There is no call that closes the payment page.
    cancel: status,
    async refund({ ref, refundId, amountFils }) {
      const order = await lookUp(ref)
      const reference = order === 'no_order' ? '' : text(order.reference_no)
      if (!reference) throw new GatewayRefused('CCAvenue has no payment for this order')
      const answer = await call('refundOrder', {
        reference_no: reference,
        refund_amount: formatAed(amountFils),
        refund_ref_no: ccavenueOrderId(refundId),
      })
      if (answer === 'no_order') return { state: 'failed', ref: refundId }
      const outcome = text(answer.refund_status)
      if (outcome === '0') return { state: 'done', ref: ccavenueOrderId(refundId) }
      if (outcome === '1') return { state: 'failed', ref: refundId }
      throw new GatewayUnreachable('CCAvenue did not say what became of the refund')
    },
    // What comes with the guest is encrypted and not signed. Reading it would answer differently on a broken
    // message than on a whole one, so it is not read: the company is asked about every payment anyway.
    readCallback() {
      return null
    },
  }
}

const company: GatewayCompany = {
  id: 'ccavenue',
  name: { en: 'CCAvenue', ar: 'سي سي أفنيو' },
  kind: 'card',
  fields: [
    {
      key: 'merchantId',
      label: { en: 'Merchant ID', ar: 'رقم التاجر (Merchant ID)' },
      hint: {
        en: 'CCAvenue account: Settings, API Keys. The test account has its own',
        ar: 'حساب CCAvenue: من Settings ثم API Keys. ولحساب التجربة رقم خاص به',
      },
      secret: false,
      need: 'pay',
    },
    {
      key: 'accessCode',
      label: { en: 'Access code', ar: 'رمز الدخول (Access code)' },
      hint: {
        en: 'CCAvenue account: Settings, API Keys',
        ar: 'حساب CCAvenue: من Settings ثم API Keys',
      },
      // The guest's browser carries it to CCAvenue.
      secret: false,
      need: 'pay',
    },
    {
      key: 'workingKey',
      label: { en: 'Working key', ar: 'مفتاح التشفير (Working key)' },
      hint: {
        en: "Settings, API Keys. Ask CCAvenue to register this system's web address and its server's IP address",
        ar: 'من Settings ثم API Keys. اطلبوا من CCAvenue تسجيل عنوان موقع هذا النظام وعنوان IP لخادمه',
      },
      secret: true,
      need: 'pay',
    },
  ],
  addresses: { test: ADDRESS, live: ADDRESS },
  can: {
    hostedPage: true,
    refunds: 'full_and_part',
    // Nothing says a repeated refund with our reference pays once.
    repeatableRefunds: false,
    holdAndCapture: false,
    wallets: [],
    payByLink: false,
    news: 'polling',
    payLater: false,
  },
  confirmed: false,
  sources: [
    'https://github.com/ccavenue/CCAvenueMCPG (commit 7d4d688, 2014): encryption, form fields, path; read 2027-01-02',
    "CCAvenue Merchant's API Implementation Guide 1.2 (22 May 2018), copy at jcrcab.com/wp-content/uploads/2020/08/CCAvenues_API_Vers-1_2_22052018-1.pdf, read only as web search extracts 2027-01-02: status and refund API",
    'UAE hosts: not from a source of CCAvenue; seen only in integrations by others, 2027-01-02',
    'order_card_name of the status answer: the API guide 1.2 above, search extracts, seen 2027-01-02',
  ],
  connect,
}
export default company
