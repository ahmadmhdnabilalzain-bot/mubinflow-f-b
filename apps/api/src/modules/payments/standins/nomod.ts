import { formatAed, parseAed } from '@mubinflow/core'
import { network, type Standin, type StandinAnswer, type StandinRequest } from './kit.ts'

const values = { secretKey: 'sk_test_nomod_standin' }

interface Checkout {
  id: string
  reference: string
  fils: number
  status: 'created' | 'paid' | 'cancelled' | 'expired'
  refunded: number
}

/** The currencies Nomod lists as active (API reference, "Get Currencies"). */
const CURRENCIES = ['AED', 'USD', 'EUR', 'GBP', 'SAR']
/** assumed: two decimals at most, as every amount in its examples is written. */
const AMOUNT = /^\d+(\.\d{1,2})?$/
/** Without one of these the answer is "field_required" (API reference, "Create Checkout"). */
const REQUIRED = [
  'reference_id',
  'amount',
  'currency',
  'items',
  'success_url',
  'failure_url',
  'cancelled_url',
]

const standin: Standin = {
  values,
  open() {
    const checkouts = new Map<string, Checkout>()
    const shown = (c: Checkout) => ({
      id: c.id,
      url: `https://checkout.nomod.com/${c.id}`,
      reference_id: c.reference,
      status: c.status,
      amount: formatAed(c.fils),
      currency: 'AED',
      charges: c.status === 'paid' ? [{ id: `ch_${c.id}`, status: 'paid' }] : [],
    })
    // The codes of its error list; that they come with 400 is assumed.
    const no = (code: string): StandinAnswer => ({ status: 400, body: { error: { code } } })
    const handle = ({ method, url, headers, body }: StandinRequest): StandinAnswer => {
      if (headers['x-api-key'] !== values.secretKey) return { status: 401, body: {} }
      const path = url.pathname.replace('/v1', '')
      const sent = body ? (JSON.parse(body) as Record<string, unknown>) : {}
      if (method === 'GET' && path === '/charges') return { body: { results: [], count: 0 } }
      if (method === 'POST' && path === '/checkout') {
        if (REQUIRED.some((name) => !sent[name])) return no('field_required')
        if (!CURRENCIES.includes(String(sent.currency))) return no('invalid_currency')
        if (String(sent.reference_id).length > 100) return no('invalid_reference_id')
        const items = sent.items as { unit_amount: string; quantity: number }[]
        if (!Array.isArray(items) || items.length === 0) return no('field_required')
        const amounts = [String(sent.amount), ...items.map((i) => String(i.unit_amount))]
        if (amounts.some((a) => !AMOUNT.test(a)) || Number(sent.amount) <= 0) return no('invalid_amount')
        const fils = parseAed(String(sent.amount))
        const sum = items.reduce((total, i) => total + parseAed(i.unit_amount) * i.quantity, 0)
        // assumed: items that do not add up to the amount are refused.
        if (sum !== fils) return no('invalid_amount')
        const checkout: Checkout = {
          id: `co_${checkouts.size + 1}`,
          reference: String(sent.reference_id),
          fils,
          status: 'created',
          refunded: 0,
        }
        checkouts.set(checkout.id, checkout)
        return { body: shown(checkout) }
      }
      const [, kind, id = '', action] = path.split('/')
      if (kind === 'checkout') {
        const checkout = checkouts.get(id)
        return checkout ? { body: shown(checkout) } : { status: 404, body: {} }
      }
      const checkout = checkouts.get(id.replace('ch_', ''))
      if (kind === 'charges' && method === 'GET' && checkout?.status === 'paid') {
        return { body: { id, status: 'paid', source: { scheme: 'visa', issuer_country: 'AE' } } }
      }
      if (action !== 'refund' || !checkout) return { status: 404, body: {} }
      if (checkout.status !== 'paid') return no('charge_not_paid')
      if (checkout.refunded === checkout.fils) return no('charge_already_refunded')
      if (!AMOUNT.test(String(sent.amount)) || Number(sent.amount) <= 0) return no('invalid_refund_amount')
      const amount = parseAed(String(sent.amount))
      if (checkout.refunded + amount > checkout.fils) return no('refund_amount_exceeds')
      checkout.refunded += amount
      return { body: { message: 'Refund initiated' } }
    }
    const { send, requests } = network(handle)
    const get = (ref: string) => checkouts.get(ref) as Checkout
    return {
      send,
      requests,
      askedFils: (ref) => checkouts.get(ref)?.fils ?? null,
      pay: (ref) => {
        get(ref).status = 'paid'
      },
      decline: (ref) => {
        get(ref).status = 'cancelled'
      },
      callback: () => null,
      refundedFils: (ref) => checkouts.get(ref)?.refunded ?? 0,
    }
  },
}
export default standin
