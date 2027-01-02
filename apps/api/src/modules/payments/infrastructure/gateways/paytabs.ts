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
} from '../gateway.ts'
import { hmacHex, sameSignature } from '../signature.ts'

/**
 * PayTabs hosted payment page (payment/request, payment/query). Amounts are dirhams as decimal numbers. Written from
 * PayTabs' own SDKs, never run against the real service.
 *
 * Not confirmed from a source:
 * - What payment/query answers for a page nobody has paid on yet, and for a reference it does not know. An answer
 *   without a payment_result that is an error counts as a refusal.
 * - The error code for bad keys when the HTTP status is not 401 (check() then reads the message).
 * - No call that closes a payment page is known.
 * - The wallets, pay by link and hold and capture listed as abilities: they depend on the account.
 */

const REGIONS: Record<string, string> = {
  ARE: 'https://secure.paytabs.com',
  SAU: 'https://secure.paytabs.sa',
  OMN: 'https://secure-oman.paytabs.com',
  JOR: 'https://secure-jordan.paytabs.com',
  EGY: 'https://secure-egypt.paytabs.com',
  IRQ: 'https://secure-iraq.paytabs.com',
  KWT: 'https://secure-kuwait.paytabs.com',
  MAR: 'https://secure-morocco.paytabs.com',
  QAT: 'https://secure-doha.paytabs.com',
  GLOBAL: 'https://secure-global.paytabs.com',
}

interface Transaction {
  cart_id?: string
  tran_ref?: string
  previous_tran_ref?: string
  tran_type?: string
  profile_id?: number | string
  redirect_url?: string
  cart_amount?: string | number
  cart_currency?: string
  tran_total?: string | number
  tran_currency?: string
  payment_result?: { response_status?: string }
  payment_info?: { card_scheme?: string }
  code?: number
  message?: string
}

/** Null when it is not an amount we can read without guessing. */
function filsOf(amount: string | number | undefined): number | null {
  try {
    return parseAed(String(amount).replace(/(\.\d\d)0+$/, '$1'))
  } catch {
    return null
  }
}

/** A authorised, H on hold, P pending, V voided, E error, D declined, X expired, C cancelled. */
const FAILED = ['V', 'E', 'D', 'X', 'C']

function statusOf(transaction: Transaction): GatewayStatus {
  const code = transaction.payment_result?.response_status ?? ''
  const charged = filsOf(transaction.tran_total)
  // What was really charged, and in what money.
  const amountFils = charged || filsOf(transaction.cart_amount)
  const currency = (charged && transaction.tran_currency) || transaction.cart_currency
  const type = transaction.tran_type?.toLowerCase()
  let state: GatewayStatus['state'] = FAILED.includes(code) ? 'failed' : 'pending'
  // An "auth" that is authorised has only held the money.
  if (code === 'A' && (!type || type === 'sale') && amountFils !== null) state = 'paid'
  const status: GatewayStatus = {
    state,
    amountFils,
    ...(currency ? { currency } : {}),
    ...(transaction.cart_id ? { reference: transaction.cart_id } : {}),
  }
  // No field for the country that issued the card could be confirmed.
  return paidWith(status, transaction.payment_info?.card_scheme)
}

/** The signature of what the guest's browser posts back: the filled fields in order, encoded as PHP does. */
export function paytabsBrowserSignature(serverKey: string, form: URLSearchParams): string {
  const encode = (text: string) =>
    encodeURIComponent(text)
      .replace(/[!'()*~]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
      .replaceAll('%20', '+')
  const fields = [...form]
    .filter(([name, value]) => name !== 'signature' && value !== '')
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return hmacHex(serverKey, fields.map(([name, value]) => `${encode(name)}=${encode(value)}`).join('&'))
}

export function paytabsGateway(
  serverKey: string,
  profileId: string,
  base: string,
  send: Fetch = fetch,
): PaymentGateway {
  const post = async (path: string, body: Record<string, unknown>) =>
    (await callGateway(send, `${base}${path}`, {
      method: 'POST',
      headers: { authorization: serverKey, 'content-type': 'application/json' },
      body: JSON.stringify({ profile_id: Number(profileId), ...body }),
    })) as Transaction
  const find = async (ref: string) => {
    const answer = await post('/payment/query', { tran_ref: ref })
    if (!answer.payment_result && (answer.code !== undefined || answer.message)) {
      throw new GatewayRefused('PayTabs refused the request')
    }
    return answer
  }
  const money = (fils: number) => Number(formatAed(fils))

  return {
    async check() {
      try {
        const answer = await post('/payment/query', { tran_ref: 'TST0000000000000' })
        if (/authenticat|authoriz|profile/i.test(answer.message ?? '')) {
          throw new GatewayRefused('PayTabs did not take the keys')
        }
      } catch (error) {
        // "Not found" proves the keys were taken.
        if (!(error instanceof GatewayRefused && (error.status === 400 || error.status === 404))) throw error
      }
    },
    async createPayment(input) {
      const created = await post('/payment/request', {
        tran_type: 'sale',
        tran_class: 'ecom',
        cart_id: input.paymentId,
        cart_currency: 'AED',
        cart_amount: money(input.amountFils),
        cart_description: input.description,
        paypage_lang: input.language,
        hide_shipping: true,
        // PayTabs posts the browser back, cancelled or not.
        return: input.returnUrl,
        callback: input.notifyUrl,
      })
      if (!created.tran_ref || !created.redirect_url) {
        throw new GatewayRefused('PayTabs did not give a payment page')
      }
      return { ref: created.tran_ref, payUrl: created.redirect_url }
    },
    async status(ref) {
      return statusOf(await find(ref))
    },
    async cancel(ref) {
      return statusOf(await find(ref))
    },
    async refund({ ref, refundId, amountFils }) {
      let answer: Transaction
      try {
        answer = await post('/payment/request', {
          tran_type: 'refund',
          tran_class: 'ecom',
          tran_ref: ref,
          cart_id: refundId,
          cart_currency: 'AED',
          cart_amount: money(amountFils),
          cart_description: 'Refund',
        })
      } catch (error) {
        // "Duplicate Request": one like it was already taken, and what became of it is not said.
        if (error instanceof GatewayRefused && error.status === 409) {
          throw new GatewayUnreachable('PayTabs says this refund was asked for before')
        }
        throw error
      }
      const code = answer.payment_result?.response_status ?? ''
      if (code === 'A') return { state: 'done', ref: answer.tran_ref ?? refundId }
      if (FAILED.includes(code)) return { state: 'failed', ref: answer.tran_ref ?? refundId }
      if (!code && answer.code !== undefined) throw new GatewayRefused('PayTabs refused the refund')
      // P: a person at PayTabs still has to approve it. It must not be sent again.
      throw new GatewayUnreachable('PayTabs has not decided the refund')
    },
    readCallback({ rawBody, headers }) {
      if (!serverKey) throw new BadSignature()
      if (!rawBody.startsWith('{')) {
        const form = new URLSearchParams(rawBody)
        const given = form.get('signature')
        if (!given || !sameSignature(given, paytabsBrowserSignature(serverKey, form)))
          throw new BadSignature()
        const ref = form.get('tranRef')
        return ref ? { ref, askAgain: true } : null
      }
      const signature = headers.signature
      if (typeof signature !== 'string' || !sameSignature(signature, hmacHex(serverKey, rawBody))) {
        throw new BadSignature()
      }
      const message = JSON.parse(rawBody) as Transaction
      if (message.profile_id !== undefined && String(message.profile_id) !== profileId) {
        throw new BadSignature()
      }
      // Refunds, voids and captures are told of on the same address: only the sale itself matters here.
      if (!message.tran_ref || message.previous_tran_ref || message.tran_type?.toLowerCase() !== 'sale') {
        return null
      }
      return {
        ref: message.tran_ref,
        eventId: `${message.tran_ref}:${message.payment_result?.response_status ?? ''}`,
        ...statusOf(message),
      }
    },
  }
}

const company: GatewayCompany = {
  id: 'paytabs',
  name: { en: 'PayTabs', ar: 'بيتابس' },
  kind: 'card',
  fields: [
    {
      key: 'profileId',
      shape: '\\d+',
      label: { en: 'Profile ID', ar: 'رقم الملف التعريفي (Profile ID)' },
      hint: {
        en: 'PayTabs dashboard: Developers, Key management',
        ar: 'لوحة بيتابس: Developers ثم Key management',
      },
      secret: false,
      need: 'pay',
    },
    {
      key: 'secretKey',
      label: { en: 'Server key', ar: 'مفتاح الخادم (Server Key)' },
      hint: {
        en: 'PayTabs dashboard: Developers, Key management',
        ar: 'لوحة بيتابس: Developers ثم Key management',
      },
      secret: true,
      need: 'pay',
    },
    {
      key: 'region',
      label: { en: 'Where the account was opened', ar: 'بلد فتح الحساب' },
      secret: false,
      need: 'optional',
      options: [
        { value: 'ARE', label: { en: 'United Arab Emirates', ar: 'الإمارات العربية المتحدة' } },
        { value: 'SAU', label: { en: 'Saudi Arabia', ar: 'المملكة العربية السعودية' } },
        { value: 'OMN', label: { en: 'Oman', ar: 'عُمان' } },
        { value: 'JOR', label: { en: 'Jordan', ar: 'الأردن' } },
        { value: 'EGY', label: { en: 'Egypt', ar: 'مصر' } },
        { value: 'IRQ', label: { en: 'Iraq', ar: 'العراق' } },
        { value: 'KWT', label: { en: 'Kuwait', ar: 'الكويت' } },
        { value: 'MAR', label: { en: 'Morocco', ar: 'المغرب' } },
        { value: 'QAT', label: { en: 'Qatar', ar: 'قطر' } },
        { value: 'GLOBAL', label: { en: 'Global', ar: 'عالمي' } },
      ],
    },
  ],
  addresses: { test: REGIONS.ARE as string, live: REGIONS.ARE as string },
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
    'https://github.com/paytabscom/php-sdk (commit 6a4aba5), read 2027-01-02',
    'https://github.com/paytabscom/paytabs-php-laravel-package (commit 1097113), read 2027-01-02',
    'payment_info.card_scheme: github.com/paytabscom/php-sdk PaymentInfo.php and paytabs-woocommerce (commit 3be94c6), seen 2027-01-02',
  ],
  connect: ({ values }, { send }) =>
    paytabsGateway(
      values.secretKey ?? '',
      values.profileId ?? '',
      REGIONS[values.region ?? 'ARE'] ?? (REGIONS.ARE as string),
      send,
    ),
}
export default company
