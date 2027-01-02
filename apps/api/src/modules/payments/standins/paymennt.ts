import { formatAed, parseAed } from '@mubinflow/core'
import { network, type Standin, type StandinAnswer, type StandinRequest } from './kit.ts'

const values = { apiKey: 'paymennt-key-standin', secretKey: 'mer_paymennt_standin' }

interface Checkout {
  id: string
  fils: number
  status: 'PENDING' | 'PAID' | 'FAILED' | 'CANCELLED' | 'REFUNDED' | 'PARTIALLY_REFUNDED'
  refunded: number
}

/** assumed: dirhams only, and two decimals at most. The description asks for a currency code and a number. */
const AMOUNT = /^\d+(\.\d{1,2})?$/
const amountOk = (value: unknown) => AMOUNT.test(String(value)) && Number(value) > 0

const standin: Standin = {
  values,
  open() {
    const checkouts = new Map<string, Checkout>()
    const requestIds = new Set<string>()
    const ok = (c: Checkout): StandinAnswer => ({
      body: {
        success: true,
        result: {
          id: c.id,
          redirectUrl: `https://pay.paymennt.com/checkout/${c.id}`,
          status: c.status,
          amount: Number(formatAed(c.fils)),
          currency: 'AED',
          totalRefunded: Number(formatAed(c.refunded)),
        },
      },
    })
    const no = (status = 400): StandinAnswer => ({ status, body: { success: false, error: 'stand-in' } })
    const handle = ({ method, url, headers, body }: StandinRequest): StandinAnswer => {
      if (
        headers['x-pointcheckout-api-key'] !== values.apiKey ||
        headers['x-pointcheckout-api-secret'] !== values.secretKey
      ) {
        return no(401)
      }
      const [, , , kind, id, action] = url.pathname.split('/')
      if (kind !== 'checkout') return no(404)
      if (method === 'GET' && !id) return { body: { success: true, result: { content: [] } } }
      if (method === 'POST' && id === 'link') {
        const sent = JSON.parse(body) as Record<string, unknown>
        const needed = ['amount', 'currency', 'description', 'orderId', 'requestId']
        if (needed.some((name) => !sent[name])) return no()
        if (sent.currency !== 'AED' || !amountOk(sent.amount)) return no()
        // Its OpenAPI description: expiresIn 15 to 10080 minutes, language 2 or 3 letters.
        const { expiresIn, language } = sent
        if (expiresIn !== undefined) {
          const minutes = Number(expiresIn)
          if (!Number.isInteger(minutes) || minutes < 15 || minutes > 10_080) return no()
        }
        if (language !== undefined && !/^.{2,3}$/.test(String(language))) return no()
        // The description calls requestId unique. That a repeat is refused is assumed:.
        if (requestIds.has(String(sent.requestId))) return no()
        requestIds.add(String(sent.requestId))
        const checkout: Checkout = {
          id: `chk_${checkouts.size + 1}`,
          fils: parseAed(String(sent.amount)),
          status: 'PENDING',
          refunded: 0,
        }
        checkouts.set(checkout.id, checkout)
        return ok(checkout)
      }
      const checkout = checkouts.get(id ?? '')
      if (!checkout) return no()
      if (action === 'cancel') {
        if (checkout.status !== 'PENDING') return no()
        checkout.status = 'CANCELLED'
      }
      if (action === 'refund') {
        // amount, currency and note are all required, and the amount is above zero.
        const { amount: asked, currency, note } = Object.fromEntries(url.searchParams)
        if (!amountOk(asked) || currency !== 'AED' || !note) return no()
        const amount = parseAed(String(asked))
        // assumed: only a paid checkout gives money back, and never more than it took.
        const paid = checkout.status === 'PAID' || checkout.status === 'PARTIALLY_REFUNDED'
        if (!paid || checkout.refunded + amount > checkout.fils) return no()
        checkout.refunded += amount
        checkout.status = checkout.refunded === checkout.fils ? 'REFUNDED' : 'PARTIALLY_REFUNDED'
      }
      return ok(checkout)
    }
    const { send, requests } = network(handle)
    const get = (ref: string) => checkouts.get(ref) as Checkout
    return {
      send,
      requests,
      askedFils: (ref) => checkouts.get(ref)?.fils ?? null,
      pay: (ref) => {
        get(ref).status = 'PAID'
      },
      decline: (ref) => {
        get(ref).status = 'FAILED'
      },
      callback: () => null,
      refundedFils: (ref) => checkouts.get(ref)?.refunded ?? 0,
    }
  },
}
export default standin
