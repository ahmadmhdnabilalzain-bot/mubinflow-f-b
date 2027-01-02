import { formatAed, parseAed } from '@mubinflow/core'
import { paidWith } from '../card.ts'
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
 * Nomod's Hosted Checkout. Amounts are dirhams as text with two decimals. Nomod's own documentation host could not be
 * read: this follows what its public reference pages show in search results and several independent integrations that
 * use it. Never run against a real account.
 *
 * NOT CONFIRMED:
 * - whether POST /checkout insists on "customer" (every integration read sends the buyer's name, email and phone, which
 *   we do not have here) and on which fields of an item;
 * - the values of a charge's status ("paid" and "authorised" are both seen); the checkout's own status decides;
 * - the body and the answer of POST /charges/{id}/refund, and whether it honours any idempotency;
 * - the answer to a wrong key, and whether a key of type "Hosted Checkout" alone may list charges.
 * Webhooks are not read: as far as could be seen they name the charge and our reference but not the checkout, which is
 * what status() needs, and their signature could not be confirmed. Every payment is asked about instead.
 */
const BASE = 'https://api.nomod.com/v1'

interface Charge {
  id?: string
  status?: string
  source?: { scheme?: string; issuer_country?: string }
}

interface Checkout {
  reference_id?: string
  id?: string
  url?: string
  status?: string
  amount?: string | number
  currency?: string
  charges?: Charge[]
}

const STATE: Record<string, GatewayStatus['state']> = {
  paid: 'paid',
  cancelled: 'failed',
  expired: 'failed',
}

const filsOf = (amount: unknown): number | null => {
  if (typeof amount !== 'string' && typeof amount !== 'number') return null
  try {
    return parseAed(String(amount).replace(/(\.\d\d)0+$/, '$1'))
  } catch {
    return null
  }
}

const statusOf = (checkout: Checkout): GatewayStatus => ({
  state: STATE[checkout.status ?? ''] ?? 'pending',
  amountFils: filsOf(checkout.amount),
  ...(checkout.currency ? { currency: checkout.currency.toUpperCase() } : {}),
  ...(checkout.reference_id ? { reference: checkout.reference_id } : {}),
})

/** Statuses under which a charge of a paid checkout holds money that can go back. */
const TOOK_MONEY = ['paid', 'captured', 'authorised', 'partially_refunded', 'refunded']

export function nomodGateway(key: string, send: Fetch, address = BASE): PaymentGateway {
  const call = (method: string, path: string, body?: unknown) =>
    callGateway(send, `${address}${path}`, {
      method,
      headers: { 'x-api-key': key, 'content-type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
  const checkout = async (ref: string) =>
    (await call('GET', `/checkout/${encodeURIComponent(ref)}`)) as Checkout
  const chargeOf = ({ charges = [] }: Checkout) =>
    charges.find((c) => TOOK_MONEY.includes((c.status ?? '').toLowerCase())) ??
    (charges.length === 1 ? charges[0] : undefined)
  /** The card is only on the charge itself. Not getting it leaves a paid checkout paid. */
  const status = async (ref: string) => {
    const found = await checkout(ref)
    const answer = statusOf(found)
    const id = chargeOf(found)?.id
    if (answer.state !== 'paid' || !id) return answer
    try {
      const { source } = (await call('GET', `/charges/${encodeURIComponent(id)}`)) as Charge
      return paidWith(answer, source?.scheme, source?.issuer_country)
    } catch (error) {
      if (!(error instanceof GatewayRefused || error instanceof GatewayUnreachable)) throw error
      return answer
    }
  }

  return {
    async check() {
      await call('GET', '/charges?page_size=1')
    },
    async createPayment(input) {
      const amount = formatAed(input.amountFils)
      const created = (await call('POST', '/checkout', {
        reference_id: input.paymentId,
        amount,
        currency: 'AED',
        items: [
          {
            item_id: input.paymentId,
            name: input.description,
            quantity: 1,
            unit_amount: amount,
            total_amount: amount,
            net_amount: amount,
          },
        ],
        success_url: input.successUrl,
        failure_url: input.cancelUrl,
        cancelled_url: input.cancelUrl,
      })) as Checkout
      if (!created.id || !created.url) throw new GatewayRefused('Nomod did not give a payment page')
      return { ref: created.id, payUrl: created.url }
    },
    status,
    // No call that closes a checkout could be confirmed: it runs out by itself.
    cancel: status,
    async refund({ ref, refundId, amountFils }) {
      const charge = chargeOf(await checkout(ref))
      if (!charge?.id) throw new GatewayRefused('Nomod shows no charge for this payment')
      await call('POST', `/charges/${encodeURIComponent(charge.id)}/refund`, {
        amount: formatAed(amountFils),
      })
      // The answer is only a message: there is no id of the refund to keep.
      return { state: 'done', ref: refundId }
    },
    readCallback() {
      return null
    },
  }
}

const company: GatewayCompany = {
  id: 'nomod',
  name: { en: 'Nomod', ar: 'نومود' },
  kind: 'card',
  fields: [
    {
      key: 'secretKey',
      label: { en: 'API key', ar: 'مفتاح الربط (API key)' },
      hint: {
        en: 'Nomod app or dashboard: Settings, Tools & customisations, Apps & APIs. Select all key types',
        ar: 'تطبيق نومود أو لوحته: Settings ثم Tools & customisations ثم Apps & APIs. اختر كل أنواع المفتاح',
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
    holdAndCapture: false,
    wallets: ['apple_pay', 'google_pay'],
    payByLink: true,
    news: 'polling',
    payLater: false,
  },
  confirmed: false,
  sources: [
    'nomod.com/docs/api-reference (create, retrieve checkout, refund charge), as summarised by web search, read 2027-01-02',
    'github.com/flexprice/flexprice internal/integration/nomod, github.com/peterk1122/vantratours, github.com/Prichuprabha/pavnika: requests and answers, read 2027-01-02',
    'source.scheme and source.issuer_country: nomod.com/docs/api-reference/retrieve-charge, search excerpts, seen 2027-01-02',
  ],
  connect: (account, { send }) =>
    nomodGateway(account.values.secretKey ?? '', send, addressOf(company, account)),
}
export default company
