import { createHash } from 'node:crypto'
import { formatAed, parseAed } from '@mubinflow/core'
import { paidWith } from '../card.ts'
import {
  BadSignature,
  callGateway,
  type Fetch,
  type GatewayCompany,
  GatewayRefused,
  type GatewayStatus,
  GatewayUnreachable,
  type PaymentGateway,
  requestGateway,
} from '../gateway.ts'
import { sameSignature } from '../signature.ts'

/**
 * Telr's hosted payment page (order.json) and remote API (remote.xml). Amounts are dirhams with two decimals.
 * Written from Telr's own plugins, never run against the real service.
 *
 * Not confirmed from a source:
 * - Order status 2 ("authorised"): one Telr plugin counts it as paid, another as only authorised. It stays pending.
 * - "tran_order" in the callback being the order reference. If it is not, the check-back finds the payment.
 * - check(): that savedcardslist.json answers code 200 for good keys and a customer it does not know, and another
 *   code for bad keys.
 * - Whether order.json takes a new order without the billing fields the plugins send.
 * - The answer of remote.xml for a refund that is refused or waits (only "A" is certain).
 * - No call that closes a payment page is known.
 * - The wallets, pay by link and hold and capture listed as abilities: they depend on the account.
 */

const BASE = 'https://secure.telr.com/gateway'

/** The fields tran_check is made of, in Telr's order. */
export const TELR_CHECK_FIELDS = [
  'tran_store',
  'tran_cartid',
  'tran_order',
  'tran_ref',
  'tran_type',
  'tran_authstatus',
  'tran_authcode',
  'tran_authmessage',
  'tran_currency',
  'tran_amount',
]

export const telrCheck = (authKey: string, form: URLSearchParams) =>
  createHash('sha1')
    .update([authKey, ...TELR_CHECK_FIELDS.map((name) => form.get(name) ?? '')].join(':'))
    .digest('hex')

interface Order {
  cartid?: string
  ref?: string
  url?: string
  amount?: string | number
  currency?: string
  status?: { code?: number | string }
  transaction?: { ref?: string; status?: string }
  card?: { type?: string; country?: string }
}

/** Null when it is not an amount we can read without guessing. */
function filsOf(amount: string | number | undefined): number | null {
  try {
    return parseAed(String(amount).replace(/(\.\d\d)0+$/, '$1'))
  } catch {
    return null
  }
}

function statusOf(order: Order): GatewayStatus {
  const code = Number(order.status?.code)
  const transaction = order.transaction?.status
  const amountFils = filsOf(order.amount)
  let state: GatewayStatus['state'] = 'pending'
  // -1 expired, -2 cancelled, -3 declined, 3 paid.
  if (code === -1 || code === -2 || code === -3) state = 'failed'
  else if (code === 3 && (transaction === undefined || transaction === 'A') && amountFils !== null) {
    state = 'paid'
  }
  const status: GatewayStatus = {
    state,
    amountFils,
    ...(order.currency ? { currency: order.currency } : {}),
    ...(order.cartid ? { reference: order.cartid } : {}),
  }
  // "type" may say credit or debit beside the scheme.
  return paidWith(status, order.card?.type?.replace(/\b(credit|debit)\b/gi, ''), order.card?.country)
}

const xml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const tag = (text: string, name: string) => new RegExp(`<${name}>([^<]*)</${name}>`).exec(text)?.[1]

export function telrGateway(
  storeId: string,
  authKey: string,
  testMode: boolean,
  send: Fetch = fetch,
  remoteKey = '',
): PaymentGateway {
  const test = testMode ? '1' : '0'
  const post = (path: string, form: Record<string, string>) =>
    callGateway(send, `${BASE}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(form).toString(),
    })
  /** order.json says no in a body of its own, with status 200. */
  const order = async (form: Record<string, string>) => {
    const answer = await post('/order.json', { ...form, ivp_store: storeId, ivp_authkey: authKey })
    if (answer.error) throw new GatewayRefused('Telr refused the request')
    if (!answer.order) throw new GatewayUnreachable('Telr answered without an order')
    return answer.order as Order
  }
  const find = (ref: string) => order({ ivp_method: 'check', order_ref: ref })

  return {
    async check() {
      const answer = await post('/savedcardslist.json', {
        api_storeid: storeId,
        api_authkey: authKey,
        api_testmode: test,
        api_custref: 'connection-check',
      })
      const list = answer.SavedCardListResponse as { Code?: number | string } | undefined
      if (Number(list?.Code) !== 200) throw new GatewayRefused('Telr did not take the keys')
    },
    async createPayment(input) {
      const created = await order({
        ivp_method: 'create',
        ivp_test: test,
        ivp_framed: '0',
        ivp_cart: input.paymentId,
        ivp_amount: formatAed(input.amountFils),
        ivp_currency: 'AED',
        ivp_desc: input.description.slice(0, 63),
        ivp_trantype: 'sale',
        ivp_lang: input.language,
        return_auth: input.successUrl,
        return_decl: input.successUrl,
        return_can: input.cancelUrl,
        ivp_update_url: input.notifyUrl,
      })
      if (!created.ref || !created.url) throw new GatewayRefused('Telr did not give a payment page')
      return { ref: created.ref, payUrl: created.url }
    },
    async status(ref) {
      return statusOf(await find(ref))
    },
    async cancel(ref) {
      return statusOf(await find(ref))
    },
    async refund({ ref, refundId, amountFils }) {
      const paid = await find(ref)
      const transaction = paid.transaction?.ref
      if (statusOf(paid).state !== 'paid' || !transaction) {
        throw new GatewayRefused('This Telr order was not paid')
      }
      if (!remoteKey) throw new GatewayRefused('The Telr remote API key is needed to refund')
      const tran = {
        type: 'refund',
        class: 'ecom',
        cartid: refundId,
        description: 'Refund',
        test,
        currency: 'AED',
        amount: formatAed(amountFils),
        ref: transaction,
      }
      const answer = await requestGateway(send, `${BASE}/remote.xml`, {
        method: 'POST',
        headers: { 'content-type': 'application/xml' },
        body: `<?xml version="1.0" encoding="UTF-8"?><remote><store>${xml(storeId)}</store><key>${xml(remoteKey)}</key><tran>${Object.entries(
          tran,
        )
          .map(([name, value]) => `<${name}>${xml(value)}</${name}>`)
          .join('')}</tran></remote>`,
      })
      const status = tag(answer, 'status')
      if (status === 'A') return { state: 'done', ref: tag(answer, 'tranref') ?? refundId }
      // E error, D declined.
      if (status === 'E' || status === 'D')
        return { state: 'failed', ref: tag(answer, 'tranref') ?? refundId }
      throw new GatewayUnreachable('Telr did not say what became of the refund')
    },
    readCallback({ rawBody }) {
      const form = new URLSearchParams(rawBody)
      const given = form.get('tran_check')
      if (!authKey || !given || !sameSignature(given.toLowerCase(), telrCheck(authKey, form))) {
        throw new BadSignature()
      }
      const ref = form.get('tran_order')
      // The signature covers only some fields, and refunds are told of here too: the order itself is asked.
      return ref ? { ref, askAgain: true } : null
    },
  }
}

const company: GatewayCompany = {
  id: 'telr',
  name: { en: 'Telr', ar: 'تلر' },
  kind: 'card',
  fields: [
    {
      key: 'storeId',
      shape: '\\d+',
      label: { en: 'Store ID', ar: 'رقم المتجر (Store ID)' },
      hint: {
        en: 'Telr Merchant Administration System: Integrations, Hosted Payment Page',
        ar: 'نظام إدارة التجار في تلر: Integrations ثم Hosted Payment Page',
      },
      secret: false,
      need: 'pay',
    },
    {
      key: 'secretKey',
      label: { en: 'Authentication key', ar: 'مفتاح المصادقة (Authentication Key)' },
      hint: {
        en: 'The key in the Hosted Payment Page V2 settings',
        ar: 'المفتاح الموجود في إعدادات Hosted Payment Page V2',
      },
      secret: true,
      need: 'pay',
    },
    {
      key: 'remoteKey',
      label: { en: 'Remote API authentication key', ar: 'مفتاح مصادقة Remote API' },
      hint: {
        en: 'In the Remote API settings. Without it refunds are made in Telr itself',
        ar: 'من إعدادات Remote API. بدونه تتم عمليات الاسترداد من تلر مباشرة',
      },
      secret: true,
      need: 'optional',
    },
  ],
  addresses: { test: BASE, live: BASE },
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
    'https://github.com/Telr-PG/telr-plugin-woocommerce (commit 35d128b), read 2027-01-02',
    'https://github.com/Telr-PG/telr-plugin-odoo17 (commit 34a4f3a), read 2027-01-02',
    'https://github.com/activemerchant/active_merchant telr.rb (commit a0214be), read 2027-01-02',
    'card.type and card.country of the check answer: WC plugin check_order (commit 35d128b above), seen 2027-01-02',
  ],
  connect: ({ values, testMode }, { send }) =>
    telrGateway(values.storeId ?? '', values.secretKey ?? '', testMode, send, values.remoteKey),
}
export default company
