import { formatAed, parseAed } from '@mubinflow/core'
import { type CardSeen, cardSeen } from '../card.ts'
import {
  addressOf,
  callGateway,
  type Fetch,
  type GatewayCompany,
  GatewayRefused,
  type GatewayStatus,
  GatewayUnreachable,
  type PaymentGateway,
} from '../gateway.ts'

/**
 * Mamo Business: one payment link for one payment, paid once. Amounts are dirhams as numbers with decimals. Written
 * from Mamo's published API description (version 1.6) and a PHP client of the API; never run against a real account.
 *
 * NOT CONFIRMED:
 * - "lang" on a link (the client lists it, the 1.6 description does not);
 * - that the charges inside a link carry no other currency than the link's;
 * - the newer name /payments for /charges (the 1.6 description says /charges);
 * - the webhook: how its signature (Mamo-Signature) is made is only said by the PHP client, so a callback is only a
 *   reason to ask. Whether a webhook can be added in the dashboard, or only through POST /webhooks, is unknown too;
 * - that a second refund with the same Idempotency-Key pays nothing twice (the client says the key is refused with
 *   409), so refunds are not sent again by themselves.
 */
const LIVE = 'https://business.mamopay.com/manage_api/v1'
const TEST = 'https://sandbox.dev.business.mamopay.com/manage_api/v1'

interface Charge {
  id?: string
  status?: string
  amount?: number | string
  amount_currency?: string
  payment_method?: { type?: string; origin?: string }
}

interface Link {
  custom_data?: { payment_id?: string }
  id?: string
  payment_url?: string
  active?: boolean
  amount_currency?: string
  charges?: Charge[]
}

const TOOK_MONEY = ['captured', 'refund_initiated', 'refunded']
const UNDER_WAY = ['confirmation_required', 'processing']

const filsOf = (amount: unknown): number | null => {
  if (typeof amount !== 'string' && typeof amount !== 'number') return null
  try {
    return parseAed(String(amount).replace(/(\.\d\d)0+$/, '$1'))
  } catch {
    return null
  }
}

const takenOf = (link: Link) => (link.charges ?? []).find((c) => TOOK_MONEY.includes(c.status ?? ''))

/** "type" is written like "CREDIT VISA", "origin" like "UAE card" or "International card". */
function cardOf({ payment_method: method }: Charge): CardSeen | undefined {
  const origin = method?.origin?.toLowerCase() ?? ''
  const card = cardSeen(
    method?.type?.replace(/^(credit|debit)\s+/i, ''),
    origin === 'uae card' ? 'AE' : undefined,
  )
  return card && origin.startsWith('international') ? { ...card, area: 'international' } : card
}

function moneyOn(link: Link): GatewayStatus {
  const paid = takenOf(link)
  if (paid) {
    const currency = paid.amount_currency ?? link.amount_currency
    const status: GatewayStatus = {
      state: 'paid',
      amountFils: filsOf(paid.amount),
      ...(currency ? { currency } : {}),
    }
    const card = cardOf(paid)
    return card ? { ...status, card } : status
  }
  // A declined card can be tried again while the link is open.
  const waiting = (link.charges ?? []).some((c) => UNDER_WAY.includes(c.status ?? ''))
  return { state: !waiting && link.active === false ? 'failed' : 'pending', amountFils: null }
}

function statusOf(link: Link): GatewayStatus {
  const reference = link.custom_data?.payment_id
  return { ...moneyOn(link), ...(reference ? { reference } : {}) }
}

export function mamoGateway(key: string, send: Fetch, address = LIVE): PaymentGateway {
  const call = (method: string, path: string, body?: unknown, idempotencyKey?: string) =>
    callGateway(send, `${address}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${key}`,
        'content-type': 'application/json',
        ...(idempotencyKey ? { 'idempotency-key': idempotencyKey } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
  const link = async (ref: string) => (await call('GET', `/links/${encodeURIComponent(ref)}`)) as Link

  return {
    async check() {
      await call('GET', '/me')
    },
    async createPayment(input) {
      const created = (await call('POST', '/links', {
        title: input.description.slice(0, 50),
        // The same number the text "123.45" stands for: nothing is calculated in floating point.
        amount: Number(formatAed(input.amountFils)),
        amount_currency: 'AED',
        capacity: 1,
        active: true,
        return_url: input.successUrl,
        failure_return_url: input.cancelUrl,
        external_id: input.paymentId,
        custom_data: { payment_id: input.paymentId },
        lang: input.language,
      })) as Link
      if (!created.id || !created.payment_url) throw new GatewayRefused('Mamo did not give a payment page')
      return { ref: created.id, payUrl: created.payment_url }
    },
    async status(ref) {
      return statusOf(await link(ref))
    },
    async cancel(ref) {
      try {
        await call('PATCH', `/links/${encodeURIComponent(ref)}`, { active: false })
      } catch (error) {
        // A link that cannot be closed, such as a used one: ask what happened to it instead.
        if (!(error instanceof GatewayRefused)) throw error
      }
      return statusOf(await link(ref))
    },
    async refund({ ref, refundId, amountFils }) {
      const charge = takenOf(await link(ref))
      if (!charge?.id) throw new GatewayRefused('Mamo has no captured payment for this link')
      let answer: { refund_status?: string }
      try {
        answer = (await call(
          'POST',
          `/charges/${encodeURIComponent(charge.id)}/refunds`,
          { amount: Number(formatAed(amountFils)) },
          refundId,
        )) as { refund_status?: string }
      } catch (error) {
        // 409: this key was used before, and whether that refund went through is not told.
        if (error instanceof GatewayRefused && error.status === 409) {
          throw new GatewayUnreachable('Mamo has seen this refund before')
        }
        throw error
      }
      return { state: /fail/i.test(answer.refund_status ?? '') ? 'failed' : 'done', ref: refundId }
    },
    readCallback({ rawBody }) {
      const message = JSON.parse(rawBody) as { payment_link_id?: unknown } | null
      const ref = message?.payment_link_id
      return typeof ref === 'string' && ref ? { ref, askAgain: true } : null
    },
  }
}

const company: GatewayCompany = {
  id: 'mamo',
  name: { en: 'Mamo', ar: 'مامو' },
  kind: 'card',
  fields: [
    {
      key: 'secretKey',
      label: { en: 'API key', ar: 'مفتاح الربط (API key)' },
      hint: {
        en: 'Mamo Business dashboard, Developer section. A sandbox account has its own key',
        ar: 'لوحة مامو للأعمال، قسم المطورين (Developer). لحساب التجربة مفتاح خاص به',
      },
      secret: true,
      need: 'pay',
    },
  ],
  addresses: { test: TEST, live: LIVE },
  can: {
    hostedPage: true,
    refunds: 'full_and_part',
    repeatableRefunds: false,
    holdAndCapture: true,
    wallets: ['apple_pay', 'google_pay'],
    payByLink: true,
    news: 'webhook',
    webhookByHand: true,
    payLater: false,
  },
  confirmed: false,
  sources: [
    "Mamo's OpenAPI 1.6 from docs.mamopay.com, as saved in github.com/fstodulski/mamo .api/apis/mamopay/openapi.json, read 2027-01-02",
    'github.com/xplicit-dev/mamopay (Packagist xplicit-dev/mamopay): idempotency, webhooks, read 2027-01-02',
    'charges[].payment_method.type and .origin ("UAE card"): the OpenAPI above; "International card": docs.mamopay.com/reference/charge-object, search excerpts, seen 2027-01-02',
  ],
  connect: (account, { send }) =>
    mamoGateway(account.values.secretKey ?? '', send, addressOf(company, account)),
}
export default company
